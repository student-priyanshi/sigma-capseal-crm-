import logging
import json
import os
import threading
import time
import urllib.error
import urllib.request
from email.utils import parsedate_to_datetime
from pathlib import Path

import firebase_admin
from django.conf import settings
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials
from google.auth import exceptions as google_auth_exceptions
from google.auth import jwt as google_jwt
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import APIException, AuthenticationFailed, PermissionDenied

from integrations.google_sheets import client

logger = logging.getLogger(__name__)
_app_lock = threading.Lock()
_clock_lock = threading.Lock()
_google_request = google_requests.Request()

FIREBASE_CERTS_URL = (
    "https://www.googleapis.com/robot/v1/metadata/x509/"
    "securetoken@system.gserviceaccount.com"
)
CLOCK_SKEW_TOLERANCE_SECONDS = 60
_CLOCK_CACHE_TTL_SECONDS = 300
_cached_google_clock = None  # (google_utc_timestamp, monotonic_timestamp)


class AuthServiceUnavailable(APIException):
    status_code = 503
    default_detail = "Authentication service is temporarily unavailable. Please try again."


def _ensure_firebase_app():
    with _app_lock:
        try:
            if not firebase_admin._apps:
                service_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()
                if service_json:
                    certificate_data = json.loads(service_json)
                    certificate = credentials.Certificate(certificate_data)
                else:
                    key_file = os.getenv("FIREBASE_SERVICE_ACCOUNT_FILE", "firebase-key.json").strip()
                    if not key_file:
                        raise ValueError("Firebase service account configuration is missing.")
                    path = Path(key_file)
                    if not path.is_absolute():
                        path = Path(settings.BASE_DIR) / path
                    if not path.is_file():
                        raise FileNotFoundError("Firebase service account file is missing.")
                    certificate = credentials.Certificate(str(path))

                expected_project = os.getenv("FIREBASE_PROJECT_ID", "").strip()
                actual_project = getattr(certificate, "project_id", None)
                if expected_project and actual_project != expected_project:
                    raise ValueError("Firebase service account project does not match FIREBASE_PROJECT_ID.")
                firebase_admin.initialize_app(certificate)
            elif os.getenv("FIREBASE_PROJECT_ID", "").strip():
                actual_project = firebase_admin.get_app().project_id
                if actual_project != os.getenv("FIREBASE_PROJECT_ID", "").strip():
                    raise ValueError("Initialized Firebase project does not match FIREBASE_PROJECT_ID.")
        except AuthServiceUnavailable:
            raise
        except Exception as error:
            # Do not log credential contents or exception text: malformed key errors can
            # contain sensitive material. The exception class is enough to guide operators.
            logger.error("Firebase Admin initialization failed; error_type=%s. Check the Render secret file or JSON secret configuration.",
                         type(error).__name__)
            raise AuthServiceUnavailable(
                "Firebase Admin service-account configuration is missing or invalid. Contact the administrator."
            ) from error


def _get_google_utc_now():
    """Return authoritative UTC timestamp derived from Google's HTTPS Date header."""
    global _cached_google_clock
    with _clock_lock:
        now_mono = time.monotonic()
        if _cached_google_clock is not None:
            google_ts, cached_mono = _cached_google_clock
            age = now_mono - cached_mono
            if 0 <= age < _CLOCK_CACHE_TTL_SECONDS:
                return google_ts + age

        req = urllib.request.Request(FIREBASE_CERTS_URL, method="HEAD")
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                date_header = resp.headers.get("Date")
        except (urllib.error.URLError, OSError) as err:
            raise firebase_auth.CertificateFetchError(
                f"Failed to fetch Google server time: {err}", cause=err
            ) from err

        if not date_header:
            raise firebase_auth.InvalidIdTokenError("Google response missing Date header.")

        google_ts = parsedate_to_datetime(date_header).timestamp()
        _cached_google_clock = (google_ts, time.monotonic())
        return google_ts


def _verify_token_against_google_clock(token, original_error):
    """Verify signature, issuer, audience, and iat/exp against Google's UTC clock."""
    google_now = _get_google_utc_now()
    offset = google_now - time.time()

    project_id = firebase_admin.get_app().project_id
    if not project_id:
        raise original_error

    try:
        header = google_jwt.decode_header(token)
        unverified_claims = google_jwt.decode(token, verify=False)
    except ValueError as err:
        raise firebase_auth.InvalidIdTokenError(str(err), cause=err) from err

    expected_issuer = f"https://securetoken.google.com/{project_id}"
    subject = unverified_claims.get("sub")
    if (
        not header.get("kid")
        or header.get("alg") != "RS256"
        or unverified_claims.get("aud") != project_id
        or unverified_claims.get("iss") != expected_issuer
        or not isinstance(subject, str)
        or not subject
        or len(subject) > 128
    ):
        raise original_error

    # Google-auth validates the signature and claims. Use the measured clock offset for
    # its first pass, then enforce the fixed tolerance against Google's authoritative clock.
    skew_bound = int(abs(offset)) + CLOCK_SKEW_TOLERANCE_SECONDS
    try:
        claims = google_id_token.verify_token(
            token,
            request=_google_request,
            audience=project_id,
            certs_url=FIREBASE_CERTS_URL,
            clock_skew_in_seconds=skew_bound,
        )
    except google_auth_exceptions.TransportError as err:
        raise firebase_auth.CertificateFetchError(str(err), cause=err) from err
    except ValueError as err:
        if "Token expired" in str(err):
            raise firebase_auth.ExpiredIdTokenError(str(err), cause=err) from err
        raise firebase_auth.InvalidIdTokenError(str(err), cause=err) from err

    iat = claims.get("iat")
    exp = claims.get("exp")
    if not isinstance(iat, (int, float)) or not isinstance(exp, (int, float)):
        raise firebase_auth.InvalidIdTokenError("Firebase ID token missing iat or exp claim.")

    if google_now < iat - CLOCK_SKEW_TOLERANCE_SECONDS:
        raise firebase_auth.InvalidIdTokenError(
            f"Token used too early against Google clock: {int(google_now)} < {int(iat)}."
        )
    if google_now > exp + CLOCK_SKEW_TOLERANCE_SECONDS:
        raise firebase_auth.ExpiredIdTokenError(
            f"Token expired against Google clock: {int(exp)} < {int(google_now)}.",
            cause=None,
        )
    auth_time = claims.get("auth_time")
    if isinstance(auth_time, (int, float)) and google_now < auth_time - CLOCK_SKEW_TOLERANCE_SECONDS:
        raise firebase_auth.InvalidIdTokenError("Token auth_time is in the future.")

    claims["uid"] = claims["sub"]
    logger.info("Verified Firebase token using Google UTC clock offset (%+ds).", int(round(offset)))
    return claims


def verify_token(token):
    _ensure_firebase_app()
    # Allow up to 60s of clock skew between local host and Google token servers.
    try:
        return firebase_auth.verify_id_token(token, clock_skew_seconds=CLOCK_SKEW_TOLERANCE_SECONDS)
    except firebase_auth.InvalidIdTokenError as err:
        message = str(err)
        if "Token used too early" in message or "Token expired" in message:
            return _verify_token_against_google_clock(token, err)
        raise


def _safe_verification_diagnostic(error):
    """Return a useful class of failure without ever echoing JWT or credential text."""
    message = str(error).lower()
    if "token used too early" in message:
        return "Firebase ID token iat is ahead of the verifier clock."
    if "token expired" in message:
        return "Firebase ID token is expired."
    if "audience" in message or "incorrect \"aud\"" in message:
        return "Firebase ID token audience does not match the backend Firebase project."
    if "issuer" in message or "incorrect \"iss\"" in message:
        return "Firebase ID token issuer does not match the backend Firebase project."
    if "signature" in message or "certificate" in message or "kid" in message:
        return "Firebase ID token signature could not be verified with Google's signing keys."
    return "Firebase ID token verification failed."


class CurrentUser:
    is_authenticated = True

    def __init__(self, record):
        self.id = record["User ID"]
        self.firebase_uid = record["Firebase UID"]
        self.name = record["Name"]
        self.email = record["Email"]
        self.role = record["Role"]

    @property
    def is_admin(self):
        return self.role == "Admin"


def find_or_link_user(claims):
    """Role always comes from the Users tab, never from the browser."""
    repo = client.get_repository()
    uid = claims["uid"]
    email = claims.get("email", "").strip().lower()
    with repo.lock:
        found = repo.find("Users", **{"Firebase UID": uid})
        if found:
            return found[0]
        # Matching by email is safe only if the person owns that inbox.
        if not email or not claims.get("email_verified"):
            raise PermissionDenied("Please verify your email first.")
        for user in repo.find("Users"):
            if user["Email"].strip().lower() == email:
                if user["Firebase UID"]:
                    raise PermissionDenied("This email is linked to another login. Ask your Admin.")
                return repo.update("Users", user["User ID"], {"Firebase UID": uid})
        if email == os.getenv("ADMIN_EMAIL", "").strip().lower():
            return repo.insert("Users", {"Firebase UID": uid, "Name": "Admin", "Email": email,
                                         "Role": "Admin", "Active": "TRUE"}, unique=["Email"])
        raise PermissionDenied("You do not have access. Ask your Admin to add your email.")


class FirebaseAuthentication(BaseAuthentication):
    def authenticate_header(self, request):
        return "Bearer"

    def authenticate(self, request):
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            return None
        token = header[7:].strip()
        if not token or token in ("null", "undefined"):
            raise AuthenticationFailed("Login expired or invalid. Please log in again.")
        try:
            claims = verify_token(token)
        except firebase_auth.CertificateFetchError as err:
            logger.warning("Failed to fetch Firebase public certificates: %s", err)
            raise AuthServiceUnavailable()
        except (ValueError, firebase_auth.InvalidIdTokenError) as err:
            diagnostic = _safe_verification_diagnostic(err)
            logger.warning("Firebase token verification failed: %s", diagnostic)
            detail = diagnostic if settings.DEBUG else "Login expired or invalid. Please log in again."
            raise AuthenticationFailed(detail)
        record = find_or_link_user(claims)
        if record["Active"].upper() != "TRUE":
            raise PermissionDenied("Your account is disabled.")
        return CurrentUser(record), None
