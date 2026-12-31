import json
import hashlib
import hmac
import logging
import os
import re
import secrets
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from rest_framework import status
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from django.utils import timezone
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.decorators import throttle_classes
from authentication.permissions import IsAdmin

from integrations.google_sheets import client
from integrations.secure_store import SecureStoreError, token_store

logger = logging.getLogger(__name__)
REQUIRED_SCOPES = {"business_management", "whatsapp_business_management", "whatsapp_business_messaging"}


class _WhatsAppUserThrottle(SimpleRateThrottle):
    rate = ""

    def get_cache_key(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return None
        return self.cache_format % {"scope": self.scope, "ident": str(request.user.id)}


class WhatsAppConnectThrottle(_WhatsAppUserThrottle):
    scope = "whatsapp_connect"
    rate = "5/hour"


class WhatsAppSignupInitThrottle(_WhatsAppUserThrottle):
    scope = "whatsapp_signup_init"
    rate = "10/hour"


class WhatsAppDisconnectThrottle(_WhatsAppUserThrottle):
    scope = "whatsapp_disconnect"
    rate = "10/hour"


class WhatsAppSendThrottle(_WhatsAppUserThrottle):
    scope = "whatsapp_send"
    rate = "60/minute"


class WhatsAppSessionLogThrottle(_WhatsAppUserThrottle):
    scope = "whatsapp_session_log"
    rate = "30/minute"


class WhatsAppUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "WhatsApp Business integration is not configured on the server."


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([WhatsAppSignupInitThrottle])
def signup_init(request):
    state = secrets.token_urlsafe(32)
    try:
        token_store.save_state(request.user.id, "whatsapp_embedded_signup", state, ttl_seconds=600)
    except SecureStoreError as error:
        raise WhatsAppUnavailable("Configure encrypted OAuth token storage before connecting WhatsApp.") from error
    return Response({"state": state, "expires_in": 600})


class MetaRequestError(Exception):
    pass


def _meta_config():
    app_id = os.getenv("META_APP_ID", "").strip()
    app_secret = os.getenv("META_APP_SECRET", "").strip()
    version = os.getenv("META_GRAPH_API_VERSION", "v27.0").strip()
    if not app_id or not app_secret or not re.fullmatch(r"v[0-9]+\.[0-9]+", version):
        raise WhatsAppUnavailable()
    return app_id, app_secret, version


def _graph_request(version, path, *, token=None, params=None, data=None, method=None):
    query = urlencode(params or {})
    url = f"https://graph.facebook.com/{version}/{path.lstrip('/')}"
    if query:
        url += "?" + query
    headers = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    body = urlencode(data or {}).encode("utf-8") if data is not None else None
    request = Request(url, data=body, headers=headers,
                      method=method or ("POST" if body is not None else "GET"))
    try:
        with urlopen(request, timeout=20) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, OSError, ValueError) as error:
        raise MetaRequestError(type(error).__name__) from error
    if not isinstance(payload, dict) or payload.get("error"):
        raise MetaRequestError("GraphApiRejectedRequest")
    return payload


def _crm_user(user_id):
    matches = client.get_repository().find("Users", **{"User ID": user_id})
    return matches[0] if len(matches) == 1 else None


def _connection_rows_for_phone(phone_number_id):
    return client.get_repository().find("WhatsAppConnections", **{"Phone Number ID": str(phone_number_id)})


def _assert_phone_available(phone_number_id, user_id):
    """Reject an already-owned number before Meta registration has side effects."""
    repo = client.get_repository()
    with repo.lock:
        active = [row for row in _connection_rows_for_phone(phone_number_id)
                  if row.get("Connection Status") == "CONNECTED"
                  and row.get("Employee ID") != str(user_id)]
        if active:
            raise ValidationError({"detail": "This WhatsApp number is already connected to another CRM employee."})
        for row in repo.find("Users"):
            other_id = row.get("User ID", "")
            if other_id == str(user_id) or row.get("WhatsApp Connected", "").upper() != "TRUE":
                continue
            try:
                existing = token_store.get(other_id, "whatsapp")
            except SecureStoreError:
                continue
            if existing and str(existing.get("phone_number_id", "")) == str(phone_number_id):
                raise ValidationError({"detail": "This WhatsApp number is already connected to another CRM employee."})


def _save_connection_metadata(user, connection, *, status_value="CONNECTED"):
    """Upsert nonsecret connection metadata; credentials remain in the encrypted vault."""
    repo = client.get_repository()
    firebase_uid = str(getattr(user, "firebase_uid", ""))
    employee_id = str(user.id)
    rows = _connection_rows_for_phone(connection["phone_number_id"])
    active_owners = [row for row in rows if row.get("Connection Status") == "CONNECTED"
                     and row.get("Employee ID") != employee_id]
    if active_owners and status_value == "CONNECTED":
        raise ValidationError({"detail": "This WhatsApp number is already connected to another CRM employee."})
    data = {
        "Firebase UID": firebase_uid,
        "Employee ID": employee_id,
        "Employee Name": str(getattr(user, "name", "")),
        "Phone Number": connection.get("phone_number", ""),
        "Phone Number ID": connection["phone_number_id"],
        "WABA ID": connection["waba_id"],
        "Business Portfolio ID": connection.get("business_portfolio_id", ""),
        "Connection Status": status_value,
        "Connected At": connection.get("connected_at", ""),
        "Token Expires At": connection.get("expires_at") or "",
        "Last Webhook Activity": connection.get("last_webhook_activity") or "",
        "Coexistence": "TRUE" if connection.get("coexistence") else "FALSE",
    }
    own = [row for row in rows if row.get("Employee ID") == employee_id]
    if own:
        return repo.update("WhatsAppConnections", own[0]["Connection ID"], data)
    return repo.insert("WhatsAppConnections", data)


def _set_connection_status(user_id, phone_number_id, value, *, last_activity=None):
    repo = client.get_repository()
    user_row = _crm_user(user_id)
    firebase_uid = user_row.get("Firebase UID", "") if user_row else ""
    for row in repo.find("WhatsAppConnections", **{"Phone Number ID": str(phone_number_id)}):
        if row.get("Employee ID") == str(user_id) and row.get("Firebase UID") == firebase_uid:
            changes = {"Connection Status": value}
            if last_activity:
                changes["Last Webhook Activity"] = last_activity
            repo.update("WhatsAppConnections", row["Connection ID"], changes)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([WhatsAppConnectThrottle])
def connect(request):
    app_id, app_secret, version = _meta_config()
    code = str(request.data.get("code", "")).strip()
    waba_id = str(request.data.get("waba_id", "")).strip()
    phone_number_id = str(request.data.get("phone_number_id", "")).strip()
    business_portfolio_id = str(request.data.get("business_portfolio_id", "")).strip()
    signup_state = str(request.data.get("state", "")).strip()
    registration_pin = str(request.data.get("registration_pin", "")).strip()
    coexistence_requested = request.data.get("coexistence_requested") is True
    if (not code or len(code) > 4096 or not re.fullmatch(r"[0-9]{5,64}", waba_id)
            or not re.fullmatch(r"[0-9]{5,64}", phone_number_id)
            or (business_portfolio_id and not re.fullmatch(r"[0-9]{5,64}", business_portfolio_id))
            or not re.fullmatch(r"[0-9]{6}", registration_pin)
            or not re.fullmatch(r"[A-Za-z0-9_-]{40,64}", signup_state)):
        raise ValidationError({"detail": "Complete Meta onboarding and provide the six-digit WhatsApp registration PIN."})

    try:
        if not token_store.consume_state(request.user.id, "whatsapp_embedded_signup", signup_state):
            raise ValidationError({"detail": "WhatsApp signup expired or could not be verified. Start Connect My WhatsApp again."})
        prior = token_store.get(request.user.id, "whatsapp")
        if prior and str(prior.get("phone_number_id", "")) != phone_number_id:
            raise ValidationError({"detail": "This CRM employee already has a connected WhatsApp number. Disconnect it before replacing it."})
        exchanged = _graph_request(version, "oauth/access_token", data={
            "client_id": app_id,
            "client_secret": app_secret,
            "code": code,
        })
        access_token = exchanged.get("access_token")
        if not access_token:
            raise MetaRequestError("CodeExchangeFailed")
        app_access_token = f"{app_id}|{app_secret}"
        debug = _graph_request(version, "debug_token", params={
            "input_token": access_token,
            "access_token": app_access_token,
        }).get("data", {})
        scopes = set(debug.get("scopes", []))
        if (debug.get("is_valid") is not True or str(debug.get("app_id")) != app_id
                or not REQUIRED_SCOPES.issubset(scopes)):
            raise MetaRequestError("TokenValidationFailed")
        if business_portfolio_id:
            portfolio = _graph_request(version, business_portfolio_id, token=access_token,
                                       params={"fields": "id"})
            if str(portfolio.get("id", "")) != business_portfolio_id:
                raise MetaRequestError("BusinessPortfolioValidationFailed")

        phone_list = _graph_request(
            version,
            f"{waba_id}/phone_numbers",
            token=access_token,
            params={"fields": "id,display_phone_number,verified_name,is_on_biz_app,platform_type"},
        ).get("data", [])
        phone = next((item for item in phone_list if str(item.get("id")) == phone_number_id), None)
        if not phone:
            raise MetaRequestError("PhoneNumberNotInWaba")
        is_coexistence = (phone.get("is_on_biz_app") is True
                          and str(phone.get("platform_type", "")).upper() == "CLOUD_API")
        coexistence_required = os.getenv("META_COEXISTENCE_ENABLED", "false").strip().lower() == "true"
        if (coexistence_requested or coexistence_required) and not is_coexistence:
            raise MetaRequestError("CoexistenceNotConfirmedByMeta")

        _assert_phone_available(phone_number_id, request.user.id)

        # Meta requires Cloud API registration and a six-digit two-step verification
        # PIN after Embedded Signup. Keep the PIN only in the encrypted backend vault.
        registered = _graph_request(version, f"{phone_number_id}/register", token=access_token, data={
            "messaging_product": "whatsapp",
            "pin": registration_pin,
        })
        if registered.get("success") is not True:
            raise MetaRequestError("PhoneRegistrationFailed")

        subscribed = _graph_request(version, f"{waba_id}/subscribed_apps", token=access_token, data={})
        if subscribed.get("success") is not True:
            raise MetaRequestError("AppSubscriptionFailed")

        expires_at = debug.get("expires_at") or exchanged.get("expires_in")
        if expires_at and int(expires_at) < 1000000000:
            expires_at = int(time.time()) + int(expires_at)
        connected_data = {
            "access_token": access_token,
            "registration_pin": registration_pin,
            "waba_id": waba_id,
            "business_portfolio_id": business_portfolio_id,
            "phone_number_id": phone_number_id,
            "phone_number": str(phone.get("display_phone_number", "")),
            "verified_name": str(phone.get("verified_name", "")),
            "connected_at": timezone.now().isoformat(),
            "last_webhook_activity": None,
            "scopes": sorted(scopes),
            "expires_at": int(expires_at) if expires_at else None,
            # Coexistence is recorded only from fields returned by Meta itself.
            "coexistence": is_coexistence,
        }
        token_store.put(request.user.id, "whatsapp", connected_data)
        try:
            _save_connection_metadata(request.user, connected_data)
            client.get_repository().update("Users", request.user.id,
                                          {"WhatsApp Connected": "TRUE"})
        except Exception:
            if prior:
                token_store.put(request.user.id, "whatsapp", prior)
                try:
                    _save_connection_metadata(request.user, prior)
                except Exception:
                    logger.warning("WhatsApp connection metadata rollback failed for the CRM user.")
            else:
                token_store.delete(request.user.id, "whatsapp")
                try:
                    _set_connection_status(request.user.id, phone_number_id, "FAILED")
                except Exception:
                    logger.warning("WhatsApp connection metadata rollback failed for the CRM user.")
            raise
        return Response({
            "connected": True,
            "phone_number": connected_data["phone_number"],
            "verified_name": connected_data["verified_name"],
        })
    except ValidationError:
        raise
    except SecureStoreError as error:
        raise WhatsAppUnavailable("Configure encrypted OAuth token storage before connecting WhatsApp.") from error
    except MetaRequestError as error:
        logger.warning("WhatsApp onboarding failed (%s).", str(error))
        public_messages = {
            "PhoneRegistrationFailed": "Meta could not register this number. Confirm the six-digit PIN and retry.",
            "AppSubscriptionFailed": "Meta verified the number but did not activate webhook delivery. Check the app subscription and retry.",
            "CoexistenceNotConfirmedByMeta": "Meta did not confirm WhatsApp Business App Coexistence for this number.",
            "PhoneNumberNotInWaba": "Meta did not confirm that the selected phone number belongs to the selected WhatsApp Business Account.",
            "TokenValidationFailed": "Meta did not grant the required WhatsApp permissions to this app.",
            "BusinessPortfolioValidationFailed": "Meta did not confirm access to the selected business portfolio.",
        }
        raise ValidationError({"detail": public_messages.get(
            str(error), "Meta could not verify the WhatsApp Business connection. Check app access and permissions.")}) from error
    except Exception as error:
        logger.warning("WhatsApp onboarding failed (%s).", type(error).__name__)
        raise WhatsAppUnavailable("WhatsApp onboarding could not be completed. Please retry.") from error


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def connection_status(request):
    try:
        stored = token_store.get(request.user.id, "whatsapp")
    except SecureStoreError:
        stored = None
    row = _crm_user(request.user.id)
    connected = bool(
        stored and row and row.get("WhatsApp Connected", "").upper() == "TRUE"
        and (not stored.get("expires_at") or stored["expires_at"] > int(time.time()))
    )
    metadata = []
    if connected:
        metadata = client.get_repository().find(
            "WhatsAppConnections", **{"Phone Number ID": stored.get("phone_number_id", "")})
        metadata = [item for item in metadata if item.get("Employee ID") == request.user.id
                    and item.get("Firebase UID") == request.user.firebase_uid]
    record = metadata[0] if len(metadata) == 1 else {}
    return Response({
        "connected": connected,
        "phone_number": stored.get("phone_number") if connected else None,
        "verified_name": stored.get("verified_name") if connected else None,
        "coexistence": bool(stored.get("coexistence")) if connected else False,
        "connected_at": stored.get("connected_at") if connected else None,
        "last_webhook_activity": record.get("Last Webhook Activity") or None,
        "employee_name": request.user.name if connected else None,
        "connection_status": "CONNECTED" if connected else "NOT_CONNECTED",
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated, IsAdmin])
def connections(request):
    """Admin-only view of nonsecret per-employee connection metadata."""
    rows = client.get_repository().find("WhatsAppConnections")
    return Response([{
        "connection_id": row.get("Connection ID"),
        "firebase_uid": row.get("Firebase UID"),
        "employee_id": row.get("Employee ID"),
        "employee_name": row.get("Employee Name"),
        "phone_number": row.get("Phone Number"),
        "phone_number_id": row.get("Phone Number ID"),
        "waba_id": row.get("WABA ID"),
        "business_portfolio_id": row.get("Business Portfolio ID") or None,
        "connection_status": row.get("Connection Status"),
        "connected_at": row.get("Connected At") or None,
        "token_expires_at": row.get("Token Expires At") or None,
        "last_webhook_activity": row.get("Last Webhook Activity") or None,
        "coexistence": row.get("Coexistence") == "TRUE",
    } for row in rows])


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([WhatsAppDisconnectThrottle])
def disconnect(request):
    try:
        stored = token_store.get(request.user.id, "whatsapp")
        if stored and stored.get("access_token"):
            _, _, version = _meta_config()
            revoked = _graph_request(version, "me/permissions", token=stored["access_token"], method="DELETE")
            if revoked.get("success") is not True:
                raise MetaRequestError("TokenRevocationFailed")
        token_store.delete(request.user.id, "whatsapp")
        client.get_repository().update("Users", request.user.id, {"WhatsApp Connected": "FALSE"})
        if stored:
            _set_connection_status(request.user.id, stored.get("phone_number_id", ""), "DISCONNECTED")
    except Exception as error:
        raise WhatsAppUnavailable("WhatsApp could not be disconnected safely.") from error
    return Response({"connected": False})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([WhatsAppSessionLogThrottle])
def signup_session_log(request):
    """Accept a minimized Embedded Signup session event without storing its payload."""
    event = str(request.data.get("event", ""))
    if event not in {"FINISH", "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING", "CANCEL", "ERROR"}:
        raise ValidationError({"detail": "Unsupported WhatsApp signup session event."})

    step = str(request.data.get("current_step", ""))[:80]
    if step and not re.fullmatch(r"[A-Z0-9_]+", step):
        step = "unknown"
    raw_code = request.data.get("error_code")
    error_code = raw_code if isinstance(raw_code, int) and 0 <= raw_code <= 99999999 else None
    session_id = str(request.data.get("session_id", ""))[:128]
    session_fingerprint = hashlib.sha256(session_id.encode("utf-8")).hexdigest()[:12] if session_id else "none"
    # Do not persist/log Meta's raw event object, IDs, tokens, phone data, or user-supplied text.
    logger.info("WhatsApp Embedded Signup session event=%s session_ref=%s step=%s error_code=%s",
                event, session_fingerprint, step or "none", error_code if error_code is not None else "none")
    return Response({"received": True})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
@throttle_classes([WhatsAppSendThrottle])
def send_message(request):
    from leads.access import get_lead_for
    lead_id = str(request.data.get("lead_id", "")).strip()
    lead = get_lead_for(request.user, lead_id) if lead_id else None
    recipient_source = (lead or {}).get("Phone", "") or request.data.get("customer_phone", "")
    recipient = re.sub(r"\D", "", str(recipient_source))
    if len(recipient) < 7 or len(recipient) > 15:
        raise ValidationError({"detail": "This lead needs a valid WhatsApp number in international format."})
    text = str(request.data.get("text", "")).strip()
    template = str(request.data.get("template", "")).strip()
    language = str(request.data.get("language", "en_US")).strip()
    if not text and not template:
        raise ValidationError({"detail": "Enter a message or an approved template name."})
    if template and (not re.fullmatch(r"[A-Za-z0-9_]{1,512}", template)
                     or not re.fullmatch(r"[a-z]{2}_[A-Z]{2}", language)):
        raise ValidationError({"detail": "Use an approved WhatsApp template and locale."})
    if text and len(text) > 4096:
        raise ValidationError({"detail": "WhatsApp message is too long."})
    try:
        stored = token_store.get(request.user.id, "whatsapp")
    except SecureStoreError:
        stored = None
    if not stored or (stored.get("expires_at") and stored["expires_at"] <= int(time.time())):
        raise ValidationError({"detail": "Connect WhatsApp again before sending."})
    _, _, version = _meta_config()
    message_payload = ({"type": "text", "text": {"body": text}} if text else
                       {"type": "template", "template": {"name": template,
                        "language": {"code": language}}})
    payload = json.dumps({"messaging_product": "whatsapp", "to": recipient, **message_payload}).encode()
    req = Request(f"https://graph.facebook.com/{version}/{stored['phone_number_id']}/messages", data=payload,
                  headers={"Authorization": f"Bearer {stored['access_token']}", "Content-Type": "application/json"}, method="POST")
    try:
        with urlopen(req, timeout=20) as response:
            result = json.loads(response.read().decode())
    except Exception as error:
        logger.warning("WhatsApp send failed (%s).", type(error).__name__)
        raise WhatsAppUnavailable("WhatsApp could not send this template message.") from error
    msg_id = (result.get("messages") or [{}])[0].get("id", "")
    event = {"type": "message", "direction": "outbound", "message_id": msg_id,
             "lead_id": lead_id, "customer": (lead or {}).get("Company Name", ""),
             "customer_phone": recipient, "text": text or f"Template: {template}",
             "status": "sent", "timestamp": int(time.time())}
    from integrations.whatsapp.live import claim_event, publish
    if msg_id:
        claim_event(f"message:{stored['phone_number_id']}:{msg_id}")
    publish(request.user.id, event)
    return Response({"sent": True, **event})


def _normalize_phone(value):
    return re.sub(r"\D", "", str(value or ""))


def _user_for_phone(phone_number_id):
    """Resolve a webhook's recipient number against encrypted per-user credentials."""
    matches = []
    for row in client.get_repository().find("Users"):
        user_id = row.get("User ID", "")
        try:
            stored = token_store.get(user_id, "whatsapp")
        except SecureStoreError:
            continue
        if (stored and str(stored.get("phone_number_id", "")) == str(phone_number_id)
                and row.get("WhatsApp Connected", "").upper() == "TRUE"):
            matches.append((user_id, stored))
    return matches[0] if len(matches) == 1 else (None, None)


def _lead_for_customer(phone, user_id):
    rows = client.get_repository().find("Leads")
    matches = [row for row in rows if _normalize_phone(row.get("Phone")) == phone]
    assigned = [row for row in matches if str(row.get("Assigned Salesperson", "")) == str(user_id)]
    if len(assigned) == 1:
        return assigned[0]
    return matches[0] if len(matches) == 1 else None


def _users_for_waba(waba_id):
    matches = []
    for row in client.get_repository().find("Users"):
        user_id = row.get("User ID", "")
        try:
            stored = token_store.get(user_id, "whatsapp")
        except SecureStoreError:
            continue
        if stored and str(stored.get("waba_id", "")) == str(waba_id):
            matches.append(user_id)
    return matches


def _live_message(item, value, *, user_id, phone_number_id, direction):
    from integrations.whatsapp.live import claim_event
    provider_id = str(item.get("id", ""))
    if not provider_id or not claim_event(f"message:{phone_number_id}:{provider_id}"):
        return None
    raw_customer = item.get("from") if direction == "inbound" else item.get("to")
    customer_phone = _normalize_phone(raw_customer)
    lead = _lead_for_customer(customer_phone, user_id) if customer_phone else None
    contacts = {str(c.get("wa_id", "")): c for c in value.get("contacts", []) if isinstance(c, dict)}
    contact = contacts.get(str(raw_customer), {})
    name = contact.get("profile", {}).get("name") or contact.get("profile", {}).get("username") or ""
    kind = item.get("type", "unknown")
    text = item.get("text", {}).get("body", "") if kind == "text" else f"[{kind} message]"
    return {"type": "message", "direction": direction, "message_id": provider_id,
            "lead_id": (lead or {}).get("Lead ID", ""),
            "customer": (lead or {}).get("Company Name", "") or name,
            "customer_phone": customer_phone, "text": text,
            "status": "received" if direction == "inbound" else "sent",
            "timestamp": item.get("timestamp", "")}


@api_view(["GET", "POST"])
@authentication_classes([])
@permission_classes([AllowAny])
def webhook(request):
    if request.method == "GET":
        verify = os.getenv("META_WEBHOOK_VERIFY_TOKEN", "")
        if (verify and request.query_params.get("hub.mode") == "subscribe"
                and hmac.compare_digest(request.query_params.get("hub.verify_token", ""), verify)):
            from django.http import HttpResponse
            return HttpResponse(request.query_params.get("hub.challenge", ""), content_type="text/plain")
        return Response(status=403)
    secret = (os.getenv("META_WEBHOOK_APP_SECRET", "").strip()
              or os.getenv("META_APP_SECRET", "").strip()).encode()
    signature = request.headers.get("X-Hub-Signature-256", "")
    expected = "sha256=" + hmac.new(secret, request.body, hashlib.sha256).hexdigest() if secret else ""
    if not expected or not hmac.compare_digest(signature, expected):
        return Response(status=403)
    try:
        payload = json.loads(request.body)
        for entry in payload.get("entry", []):
            for change in entry.get("changes", []):
                value = change.get("value", {})
                field = change.get("field", "")
                if field == "account_update" and value.get("event") in {
                    "PARTNER_REMOVED", "ACCOUNT_OFFBOARDED", "ACCOUNT_DISCONNECTED",
                    "BUSINESS_DOWNGRADE", "CHANGE_NUMBER", "COMPANION_INACTIVITY", "PRIMARY_INACTIVITY",
                    "USER_RE_REGISTERED",
                }:
                    for user_id in _users_for_waba(value.get("waba_info", {}).get("waba_id", "")):
                        # Retain encrypted credentials; Meta's account update is the authoritative status.
                        client.get_repository().update("Users", user_id, {"WhatsApp Connected": "FALSE"})
                    continue
                if field == "account_update" and value.get("event") == "ACCOUNT_RECONNECTED":
                    for user_id in _users_for_waba(value.get("waba_info", {}).get("waba_id", "")):
                        client.get_repository().update("Users", user_id, {"WhatsApp Connected": "TRUE"})
                    continue
                phone_number_id = str(value.get("metadata", {}).get("phone_number_id", ""))
                if not phone_number_id:
                    continue
                user_id, _stored = _user_for_phone(phone_number_id)
                if not user_id:
                    logger.warning("WhatsApp webhook ignored: no unique connected CRM user for phone id.")
                    continue
                activity_at = timezone.now().isoformat()
                _set_connection_status(user_id, phone_number_id, "CONNECTED", last_activity=activity_at)
                if _stored:
                    _stored["last_webhook_activity"] = activity_at
                    token_store.put(user_id, "whatsapp", _stored)
                from integrations.whatsapp.live import claim_event, publish
                if field in {"messages", "statuses"}:
                    for item in value.get("messages", []):
                        event = _live_message(item, value, user_id=user_id,
                                              phone_number_id=phone_number_id, direction="inbound")
                        if event:
                            publish(user_id, event)
                    for item in value.get("statuses", []):
                        provider_id = str(item.get("id", ""))
                        state = str(item.get("status", "unknown"))
                        if provider_id and claim_event(f"status:{phone_number_id}:{provider_id}:{state}"):
                            publish(user_id, {"type": "status", "message_id": provider_id,
                                              "status": state, "timestamp": item.get("timestamp", "")})
                elif field == "smb_message_echoes":
                    for item in value.get("message_echoes", []):
                        event = _live_message(item, value, user_id=user_id,
                                              phone_number_id=phone_number_id, direction="outbound")
                        if event:
                            publish(user_id, event)
                elif field == "smb_app_state_sync":
                    # State sync data is ephemeral; only active sessions receive it.
                    for state in value.get("state_sync", []):
                        if state.get("type") != "contact":
                            continue
                        contact = state.get("contact", {})
                        publish(user_id, {"type": "contact", "action": state.get("action", ""),
                                          "customer_phone": _normalize_phone(contact.get("phone_number")),
                                          "customer": contact.get("full_name", "")})
                # `history` is intentionally ignored: this CRM does not import prior chats.
    except (ValueError, TypeError, KeyError):
        return Response(status=400)
    return Response({"received": True})
