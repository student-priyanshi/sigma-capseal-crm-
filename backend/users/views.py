from django.core.exceptions import ValidationError
import re
import time

from django.core.validators import validate_email
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError as BadInput
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from authentication.permissions import IsAdmin
from integrations.google_sheets import client
from integrations.secure_store import (SecureStoreError, get_gmail_credentials, token_store)

ROLES = ("Admin", "Salesperson")


def public(user):
    return {"id": user["User ID"], "name": user["Name"], "email": user["Email"],
            "role": user["Role"], "active": user["Active"].upper() == "TRUE",
            "contact_email": user.get("Contact Email", ""),
            "contact_number": user.get("Contact Number", "")}


def profile_public(user):
    gmail = _provider_data(user, "Gmail Connected", "gmail")
    whatsapp = _provider_data(user, "WhatsApp Connected", "whatsapp")
    whatsapp_state = "NOT_CONNECTED"
    whatsapp_raw = None
    if user.get("WhatsApp Connected", "").upper() == "TRUE":
        try:
            whatsapp_raw = token_store.get(user["User ID"], "whatsapp")
        except SecureStoreError:
            whatsapp_raw = None
        if whatsapp_raw:
            whatsapp_state = ("REAUTHORIZATION_REQUIRED"
                              if whatsapp_raw.get("expires_at") and whatsapp_raw["expires_at"] <= int(time.time())
                              else "CONNECTED")
    return {"id": user["User ID"], "name": user["Name"], "login_email": user["Email"],
            "contact_email": user.get("Contact Email", ""),
            "contact_number": user.get("Contact Number", ""),
            "gmail_account_email": gmail.get("account_email") if gmail else None,
            "gmail_connected": _connection_is_live(user, "Gmail Connected", "gmail"),
            "whatsapp_connected": bool(whatsapp),
            "whatsapp_connection_status": whatsapp_state,
            "whatsapp_phone_number": (whatsapp or whatsapp_raw or {}).get("phone_number"),
            "whatsapp_connected_at": (whatsapp or whatsapp_raw or {}).get("connected_at"),
            "whatsapp_last_webhook_activity": (whatsapp or whatsapp_raw or {}).get("last_webhook_activity"),
            "whatsapp_coexistence": bool((whatsapp or whatsapp_raw or {}).get("coexistence"))}


def _connection_is_live(user, sheet_column, provider):
    return bool(_provider_data(user, sheet_column, provider))


def _provider_data(user, sheet_column, provider):
    if user.get(sheet_column, "").upper() != "TRUE":
        return None
    try:
        data = (get_gmail_credentials(user["User ID"]) if provider == "gmail"
                else token_store.get(user["User ID"], provider))
    except SecureStoreError:
        return None
    if provider == "whatsapp" and data and data.get("expires_at") and data["expires_at"] <= int(time.time()):
        return None
    return data


def log(repo, request, action, details):
    repo.insert("Activities", {"User ID": request.user.id, "Action": action, "Details": details})


@api_view(["GET"])
def me(request):
    u = request.user
    return Response({"id": u.id, "name": u.name, "email": u.email, "role": u.role})


@api_view(["GET", "PUT"])
@permission_classes([IsAuthenticated])
def profile(request):
    repo = client.get_repository()
    records = repo.find("Users", **{"User ID": request.user.id})
    if len(records) != 1:
        return Response({"detail": "The signed-in CRM user record could not be found."}, status=404)
    user = records[0]
    if request.method == "GET":
        return Response(profile_public(user))

    if not hasattr(request.data, "keys") or not hasattr(request.data, "get"):
        raise BadInput({"detail": "Send contact details as a JSON object."})
    allowed = {"contact_email", "contact_number"}
    if set(request.data) - allowed:
        raise BadInput({"detail": "Only contact email and contact number can be changed here."})

    contact_email = str(request.data.get("contact_email", user.get("Contact Email", ""))).strip().lower()
    contact_number = str(request.data.get("contact_number", user.get("Contact Number", ""))).strip()
    if contact_email:
        try:
            validate_email(contact_email)
        except ValidationError:
            raise BadInput({"detail": "Enter a valid contact email address."})
    if contact_number:
        compact_number = re.sub(r"[\s().-]", "", contact_number)
        if not re.fullmatch(r"\+?[0-9]{7,15}", compact_number):
            raise BadInput({"detail": "Enter a valid contact number with 7 to 15 digits."})
        contact_number = compact_number

    updated = repo.update("Users", request.user.id, {
        "Contact Email": contact_email,
        "Contact Number": contact_number,
    })
    return Response(profile_public(updated))


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated, IsAdmin])
def users(request):
    repo = client.get_repository()
    if request.method == "GET":
        return Response([public(u) for u in repo.find("Users")])
    name = str(request.data.get("name", "")).strip()
    email = str(request.data.get("email", "")).strip().lower()
    role = request.data.get("role", "Salesperson")
    try:
        validate_email(email)
    except ValidationError:
        raise BadInput({"detail": "Enter a valid email."})
    if not name or len(name) > 100 or role not in ROLES:
        raise BadInput({"detail": "Name and a valid role are required."})
    user = repo.insert("Users", {"Name": name, "Email": email, "Role": role, "Active": "TRUE"},
                       unique=["Email"])
    log(repo, request, "USER_ADDED", f"{email} as {role}")
    return Response(public(user), status=201)


@api_view(["PATCH"])
@permission_classes([IsAuthenticated, IsAdmin])
def user_detail(request, user_id):
    active = request.data.get("active")
    if not isinstance(active, bool):
        raise BadInput({"detail": "'active' must be true or false."})
    if user_id == request.user.id:
        raise BadInput({"detail": "You cannot disable your own account."})
    repo = client.get_repository()
    user = repo.update("Users", user_id, {"Active": "TRUE" if active else "FALSE"})
    log(repo, request, "USER_ENABLED" if active else "USER_DISABLED", user["Email"])
    return Response(public(user))
