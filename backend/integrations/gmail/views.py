import base64
import json
import logging
import os
import secrets
import time
from datetime import datetime, timezone
from email.message import EmailMessage
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

from django.conf import settings
from django.core import signing
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.http import HttpResponseRedirect
from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import APIException, ValidationError as BadInput
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError as GoogleApiError

from integrations.google_sheets import client
from integrations.secure_store import (SecureStoreError, delete_gmail_credentials,
                                       get_gmail_credentials, put_gmail_credentials, token_store)

logger = logging.getLogger(__name__)
GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
TOKEN_URL = "https://oauth2.googleapis.com/token"


class IntegrationUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "Gmail integration is not configured on the server."


class ProviderRequestError(Exception):
    pass


class GmailSendInternalError(APIException):
    status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
    default_detail = "Gmail sending failed in the backend. Check the Django terminal for a safe diagnostic."


def _gmail_config():
    client_id = os.getenv("GMAIL_CLIENT_ID", "").strip()
    client_secret = os.getenv("GMAIL_CLIENT_SECRET", "").strip()
    redirect_uri = os.getenv(
        "GMAIL_REDIRECT_URI", "http://127.0.0.1:8000/api/integrations/gmail/callback/"
    ).strip()
    frontend_url = os.getenv("FRONTEND_URL", "http://127.0.0.1:5173").strip().rstrip("/")
    parsed = urlparse(redirect_uri)
    if not client_id or not client_secret or not parsed.scheme or not parsed.netloc:
        raise IntegrationUnavailable()
    if parsed.scheme != "https" and parsed.hostname not in {"localhost", "127.0.0.1"}:
        raise IntegrationUnavailable("GMAIL_REDIRECT_URI must use HTTPS outside local development.")
    return client_id, client_secret, redirect_uri, frontend_url


def _provider_json(url, *, data=None, access_token=None):
    headers = {"Accept": "application/json"}
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"
    request = Request(url, data=data, headers=headers, method="POST" if data is not None else "GET")
    try:
        with urlopen(request, timeout=20) as response:
            return json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, OSError, ValueError) as error:
        # Provider response bodies can contain account or credential details; do not log or echo them.
        raise ProviderRequestError(type(error).__name__) from error


def _crm_user(user_id):
    matches = client.get_repository().find("Users", **{"User ID": user_id})
    return matches[0] if len(matches) == 1 else None


def _state_for(request):
    nonce = secrets.token_urlsafe(32)
    token_store.save_state(request.user.id, "gmail", nonce)
    return signing.dumps(
        {"user_id": request.user.id, "firebase_uid": request.user.firebase_uid, "nonce": nonce},
        salt="sigma-crm-gmail-oauth",
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def connect(request):
    client_id, _, redirect_uri, _ = _gmail_config()
    try:
        state = _state_for(request)
    except SecureStoreError as error:
        raise IntegrationUnavailable("Configure encrypted OAuth token storage before connecting Gmail.") from error
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": f"openid email {GMAIL_SEND_SCOPE}",
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
    }
    return Response({"authorization_url": "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(params)})


def _callback_redirect(frontend_url, result, reason=None):
    query = {"gmail": result}
    if reason:
        query["gmail_reason"] = reason
    return HttpResponseRedirect(f"{frontend_url}/?{urlencode(query)}#profile")


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def callback(request):
    try:
        _, client_secret, redirect_uri, frontend_url = _gmail_config()
    except IntegrationUnavailable:
        frontend_url = os.getenv("FRONTEND_URL", "http://127.0.0.1:5173").strip().rstrip("/")
        return _callback_redirect(frontend_url, "error", "server_config")
    if request.GET.get("error"):
        return _callback_redirect(frontend_url, "denied", "consent_denied")
    code = request.GET.get("code", "")
    state_value = request.GET.get("state", "")
    try:
        state = signing.loads(state_value, salt="sigma-crm-gmail-oauth", max_age=600)
        user_id = str(state["user_id"])
        firebase_uid = str(state["firebase_uid"])
        nonce = str(state["nonce"])
        if not code or not token_store.consume_state(user_id, "gmail", nonce):
            raise signing.BadSignature("Invalid or already used OAuth state.")
        row = _crm_user(user_id)
        if not row or row.get("Firebase UID") != firebase_uid or row.get("Active", "").upper() != "TRUE":
            raise signing.BadSignature("The CRM account changed during OAuth.")
        _, client_secret, redirect_uri, _ = _gmail_config()
        token_response = _provider_json(
            TOKEN_URL,
            data=urlencode({
                "code": code,
                "client_id": os.getenv("GMAIL_CLIENT_ID", "").strip(),
                "client_secret": client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            }).encode("utf-8"),
        )
        access_token = token_response.get("access_token")
        scopes = token_response.get("scope", "").split()
        if not access_token or (scopes and GMAIL_SEND_SCOPE not in scopes):
            raise ProviderRequestError("ScopeNotGranted")
        userinfo = _provider_json(USERINFO_URL, access_token=access_token)
        account_email = str(userinfo.get("email", "")).strip().lower()
        if not account_email or userinfo.get("email_verified") is not True:
            raise ProviderRequestError("EmailNotVerified")
        old = get_gmail_credentials(user_id) or {}
        refresh_token = token_response.get("refresh_token") or old.get("refresh_token")
        if not refresh_token:
            raise ProviderRequestError("OfflineAccessMissing")
        expiry = int(time.time()) + int(token_response.get("expires_in", 3600))
        saved_credentials = {
            "access_token": access_token,
            "refresh_token": refresh_token,
            "expires_at": expiry,
            "account_email": account_email,
            "scope": GMAIL_SEND_SCOPE,
        }
        previous_credentials = old or None
        put_gmail_credentials(user_id, saved_credentials)
        try:
            client.get_repository().update("Users", user_id, {"Gmail Connected": "TRUE"})
        except Exception:
            if previous_credentials:
                put_gmail_credentials(user_id, previous_credentials)
            else:
                delete_gmail_credentials(user_id)
            raise
        return _callback_redirect(frontend_url, "connected")
    except signing.BadSignature as error:
        reason = "oauth_state_invalid"
        logger.warning("Gmail OAuth callback failed (%s).", reason)
        return _callback_redirect(frontend_url, "error", reason)
    except SecureStoreError as error:
        reason = "credential_storage"
        logger.warning("Gmail OAuth callback failed (%s).", reason)
        return _callback_redirect(frontend_url, "error", reason)
    except ProviderRequestError as error:
        reason_map = {
            "ScopeNotGranted": "scope_not_granted",
            "EmailNotVerified": "email_not_verified",
            "OfflineAccessMissing": "offline_access_missing",
        }
        reason = reason_map.get(str(error), "google_exchange_failed")
        logger.warning("Gmail OAuth callback failed (%s).", reason)
        return _callback_redirect(frontend_url, "error", reason)
    except (KeyError, TypeError, ValueError) as error:
        reason = "invalid_google_response"
        logger.warning("Gmail OAuth callback failed (%s).", reason)
        return _callback_redirect(frontend_url, "error", reason)
    except Exception as error:
        reason = "server_error"
        logger.warning("Gmail OAuth callback failed (%s).", reason)
        return _callback_redirect(frontend_url, "error", reason)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def connection_status(request):
    try:
        credentials = get_gmail_credentials(request.user.id)
    except SecureStoreError:
        credentials = None
    row = _crm_user(request.user.id)
    connected = bool(credentials and row and row.get("Gmail Connected", "").upper() == "TRUE")
    return Response({
        "connected": connected,
        "account_email": credentials.get("account_email") if connected else None,
    })


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def disconnect(request):
    try:
        delete_gmail_credentials(request.user.id)
        client.get_repository().update("Users", request.user.id, {"Gmail Connected": "FALSE"})
    except Exception as error:
        raise IntegrationUnavailable("Gmail could not be disconnected safely.") from error
    return Response({"connected": False})


def _gmail_credentials(user_id):
    try:
        stored = get_gmail_credentials(user_id)
    except SecureStoreError as error:
        raise IntegrationUnavailable("Encrypted OAuth token storage is unavailable.") from error
    if not stored or not stored.get("refresh_token"):
        return None
    client_id, client_secret, _, _ = _gmail_config()
    # google-auth's Credentials.expired compares its naive utcnow() with expiry.
    # Give it a naive datetime whose value is UTC to avoid aware/naive TypeError.
    expiry = datetime.fromtimestamp(stored.get("expires_at", 0), tz=timezone.utc).replace(tzinfo=None)
    credentials = Credentials(
        token=stored.get("access_token"),
        refresh_token=stored["refresh_token"],
        token_uri=TOKEN_URL,
        client_id=client_id,
        client_secret=client_secret,
        scopes=[GMAIL_SEND_SCOPE],
        expiry=expiry,
    )
    if not credentials.valid:
        try:
            credentials.refresh(GoogleAuthRequest())
        except Exception as error:
            logger.warning("Gmail token refresh failed (%s).", type(error).__name__)
            return None
        stored.update({
            "access_token": credentials.token,
            "refresh_token": credentials.refresh_token or stored.get("refresh_token"),
            "expires_at": (
                int((credentials.expiry.replace(tzinfo=timezone.utc)
                     if credentials.expiry.tzinfo is None else credentials.expiry).timestamp())
                if credentials.expiry else int(time.time()) + 3600
            ),
        })
        put_gmail_credentials(user_id, stored)
    return stored, credentials


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def send_email(request):
    recipient = str(request.data.get("to", "")).strip()
    subject = str(request.data.get("subject", "")).strip()
    body = str(request.data.get("body", "")).strip()
    try:
        validate_email(recipient)
    except ValidationError:
        raise BadInput({"detail": "Enter a valid recipient email address."})
    if not subject or len(subject) > 200 or "\r" in subject or "\n" in subject:
        raise BadInput({"detail": "Enter a subject of 1 to 200 characters."})
    if not body or len(body) > 20000:
        raise BadInput({"detail": "Enter a message of 1 to 20,000 characters."})
    lead_id = str(request.data.get("lead_id", "")).strip()
    lead = None
    if lead_id:
        from leads.access import get_lead_for
        lead = get_lead_for(request.user, lead_id)
    try:
        connected = _gmail_credentials(request.user.id)
    except IntegrationUnavailable:
        raise
    except Exception as error:
        logger.exception("Gmail credential loading failed (%s).", type(error).__name__)
        raise GmailSendInternalError() from error
    if not connected:
        try:
            delete_gmail_credentials(request.user.id)
            client.get_repository().update("Users", request.user.id, {"Gmail Connected": "FALSE"})
        except Exception:
            pass
        raise BadInput({"detail": "Connect Gmail before sending from your account."})
    try:
        stored, credentials = connected
        message = EmailMessage()
        message["To"] = recipient
        # Gmail users.messages.send with userId=me sends from the OAuth-connected account.
        message["From"] = stored["account_email"]
        message["Subject"] = subject
        message.set_content(body)
        raw = base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")
        service = build("gmail", "v1", credentials=credentials, cache_discovery=False)
        sent = service.users().messages().send(userId="me", body={"raw": raw}).execute()
        if not isinstance(sent, dict) or not sent.get("id"):
            raise TypeError("Gmail API returned an invalid send response.")
        message_id = sent["id"]
    except GoogleApiError as error:
        provider_status = getattr(getattr(error, "resp", None), "status", "unknown")
        logger.error("Gmail API send failed (HTTP %s).", provider_status)
        raise IntegrationUnavailable("Gmail could not send this message. Reconnect Gmail and try again.") from error
    except Exception as error:
        # Traceback is useful for TypeError/client regressions; do not log request data or credentials.
        logger.exception("Gmail send failed during MIME/client/API processing (%s).", type(error).__name__)
        raise GmailSendInternalError() from error
    if lead:
        try:
            client.get_repository().insert("Conversations", {
                "Lead ID": lead_id, "Channel": "email", "Direction": "outbound", "Message": body,
                "Sent By": request.user.id, "Provider Message ID": message_id,
                "Salesperson ID": lead.get("Assigned Salesperson", request.user.id),
                "Customer": lead.get("Company Name", ""), "Customer Email": recipient,
                "Customer Phone": lead.get("Phone", ""), "Status": "sent",
            })
        except Exception as error:
            # The provider already accepted the message; report its success to avoid duplicate retries.
            logger.exception("Gmail sent but CRM conversation history update failed (%s).", type(error).__name__)
            return Response({"sent": True, "message_id": message_id, "history_saved": False,
                             "detail": "Email was sent, but CRM conversation history could not be updated."},
                            status=status.HTTP_200_OK)
    return Response({"sent": True, "message_id": message_id}, status=status.HTTP_200_OK)
