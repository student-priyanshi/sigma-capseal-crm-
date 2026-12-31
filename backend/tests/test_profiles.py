import os
import time
import base64
from email import message_from_bytes
from datetime import datetime, timedelta, timezone
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.test import SimpleTestCase

from integrations.google_sheets.repository import SheetRepository
from integrations.secure_store import get_gmail_credentials, put_gmail_credentials

from .test_sheets import FakeSheets


class ProfileApiTest(SimpleTestCase):
    def setUp(self):
        self.repo = SheetRepository(FakeSheets(), "test")
        self.repo.setup()
        self.admin = self.repo.insert("Users", {
            "Firebase UID": "uid-admin", "Name": "Morgan Admin", "Email": "admin@example.com",
            "Role": "Admin", "Active": "TRUE",
        }, unique=["Email"])
        self.salesperson = self.repo.insert("Users", {
            "Firebase UID": "uid-sales", "Name": "Asha Patel", "Email": "asha@example.com",
            "Role": "Salesperson", "Active": "TRUE",
        }, unique=["Email"])

        def claims(token):
            identity = {
                "admin-token": ("uid-admin", "admin@example.com"),
                "sales-token": ("uid-sales", "asha@example.com"),
            }[token]
            return {"uid": identity[0], "email": identity[1], "email_verified": True}

        for p in (
            patch("integrations.google_sheets.client.get_repository", return_value=self.repo),
            patch("authentication.auth.verify_token", side_effect=claims),
            patch.dict(os.environ, {"ADMIN_EMAIL": "admin@example.com"}),
        ):
            p.start()
            self.addCleanup(p.stop)

    def request(self, method, path, token, data=None):
        return getattr(self.client, method)(
            path, data, content_type="application/json",
            headers={"Authorization": f"Bearer {token}"},
        )

    def test_salesperson_reads_and_updates_only_own_contact_fields(self):
        before = self.request("get", "/api/profile/", "sales-token")
        self.assertEqual(before.status_code, 200)
        self.assertEqual(before.json()["id"], self.salesperson["User ID"])
        self.assertEqual(before.json()["name"], "Asha Patel")
        self.assertEqual(before.json()["login_email"], "asha@example.com")
        self.assertFalse(before.json()["gmail_connected"])
        self.assertFalse(before.json()["whatsapp_connected"])

        saved = self.request("put", "/api/profile/", "sales-token", {
            "contact_email": "asha.personal@example.com",
            "contact_number": "+91 (98765) 43210",
        })
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["contact_email"], "asha.personal@example.com")
        self.assertEqual(saved.json()["contact_number"], "+919876543210")

        row = self.repo.find("Users", **{"User ID": self.salesperson["User ID"]})[0]
        self.assertEqual(row["Role"], "Salesperson")
        self.assertEqual(row["Name"], "Asha Patel")
        self.assertEqual(row["Email"], "asha@example.com")
        self.assertEqual(row["Firebase UID"], "uid-sales")

    def test_admin_sees_all_contact_details_but_profile_writes_are_self_scoped(self):
        self.repo.update("Users", self.salesperson["User ID"], {
            "Contact Email": "asha.personal@example.com", "Contact Number": "+919876543210",
        })
        rows = self.request("get", "/api/users/", "admin-token")
        self.assertEqual(rows.status_code, 200)
        salesperson = next(row for row in rows.json() if row["id"] == self.salesperson["User ID"])
        self.assertEqual(salesperson["contact_email"], "asha.personal@example.com")
        self.assertEqual(salesperson["contact_number"], "+919876543210")

        denied_fields = self.request("put", "/api/profile/", "sales-token", {
            "contact_email": "other@example.com", "user_id": self.admin["User ID"],
        })
        self.assertEqual(denied_fields.status_code, 400)
        self.assertEqual(
            self.repo.find("Users", **{"User ID": self.admin["User ID"]})[0]["Contact Email"], ""
        )

    def test_profile_rejects_invalid_email_and_phone_without_saving(self):
        for data in (
            {"contact_email": "not-an-email", "contact_number": "9876543210"},
            {"contact_email": "asha.personal@example.com", "contact_number": "call me"},
        ):
            response = self.request("put", "/api/profile/", "sales-token", data)
            self.assertEqual(response.status_code, 400)
        row = self.repo.find("Users", **{"User ID": self.salesperson["User ID"]})[0]
        self.assertEqual(row["Contact Email"], "")
        self.assertEqual(row["Contact Number"], "")

    def test_salesperson_cannot_list_other_users(self):
        self.assertEqual(self.request("get", "/api/users/", "sales-token").status_code, 403)

    def test_gmail_connect_uses_server_callback_and_minimal_send_scope(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {
            "OAUTH_TOKEN_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
            "OAUTH_TOKEN_STORE_FILE": str(Path(directory) / "tokens.enc"),
            "GMAIL_CLIENT_ID": "public-client-id",
            "GMAIL_CLIENT_SECRET": "server-secret",
            "GMAIL_REDIRECT_URI": "http://127.0.0.1:8000/api/integrations/gmail/callback/",
            "FRONTEND_URL": "http://127.0.0.1:5173",
        }):
            response = self.request("post", "/api/integrations/gmail/connect/", "sales-token")
            self.assertEqual(response.status_code, 200)
            params = parse_qs(urlparse(response.json()["authorization_url"]).query)
            self.assertEqual(params["client_id"], ["public-client-id"])
            self.assertIn("https://www.googleapis.com/auth/gmail.send", params["scope"][0])
            self.assertEqual(params["access_type"], ["offline"])
            self.assertEqual(params["redirect_uri"], ["http://127.0.0.1:8000/api/integrations/gmail/callback/"])
            self.assertNotIn("server-secret", response.json()["authorization_url"])

    def test_gmail_credentials_are_encrypted_in_own_users_sheet_row(self):
        key = Fernet.generate_key().decode("ascii")
        credentials = {"access_token": "access-secret", "refresh_token": "refresh-secret",
                       "account_email": "asha.gmail@example.com"}
        with patch.dict(os.environ, {"OAUTH_TOKEN_ENCRYPTION_KEY": key}):
            put_gmail_credentials(self.salesperson["User ID"], credentials)
            stored = self.repo.find("Users", **{"User ID": self.salesperson["User ID"]})[0]
            self.assertNotIn("refresh-secret", stored["Gmail OAuth Credentials"])
            self.assertEqual(get_gmail_credentials(self.salesperson["User ID"]), credentials)
            self.assertEqual(stored["Role"], "Salesperson")
            admin = self.repo.find("Users", **{"User ID": self.admin["User ID"]})[0]
            self.assertEqual(admin["Gmail OAuth Credentials"], "")

    def test_gmail_oauth_callback_stores_verified_credentials_and_updates_status(self):
        from integrations.gmail import views as gmail_views

        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {
            "OAUTH_TOKEN_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
            "OAUTH_TOKEN_STORE_FILE": str(Path(directory) / "tokens.enc"),
            "GMAIL_CLIENT_ID": "public-client-id",
            "GMAIL_CLIENT_SECRET": "server-secret",
            "GMAIL_REDIRECT_URI": "http://127.0.0.1:8000/api/integrations/gmail/callback/",
            "FRONTEND_URL": "http://localhost:5173",
        }):
            start = self.request("post", "/api/integrations/gmail/connect/", "sales-token")
            state = parse_qs(urlparse(start.json()["authorization_url"]).query)["state"][0]
            provider_responses = [
                {"access_token": "access-secret", "refresh_token": "refresh-secret",
                 "expires_in": 3600, "scope": "openid email https://www.googleapis.com/auth/gmail.send"},
                {"email": "asha.gmail@example.com", "email_verified": True},
            ]
            with patch("integrations.gmail.views._provider_json", side_effect=provider_responses):
                response = self.client.get(
                    "/api/integrations/gmail/callback/?code=one-time-code&state=" + state
                )

            self.assertEqual(response.status_code, 302)
            self.assertEqual(response["Location"], "http://localhost:5173/?gmail=connected#profile")
            row = self.repo.find("Users", **{"User ID": self.salesperson["User ID"]})[0]
            self.assertEqual(row["Gmail Connected"], "TRUE")
            self.assertIn("Gmail OAuth Credentials", row)
            self.assertNotIn("refresh-secret", row["Gmail OAuth Credentials"])
            self.assertEqual(get_gmail_credentials(self.salesperson["User ID"])["refresh_token"], "refresh-secret")
            status = self.request("get", "/api/profile/", "sales-token")
            self.assertTrue(status.json()["gmail_connected"])

    def test_gmail_callback_reports_safe_failure_reason_to_frontend(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {
            "OAUTH_TOKEN_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
            "OAUTH_TOKEN_STORE_FILE": str(Path(directory) / "tokens.enc"),
            "GMAIL_CLIENT_ID": "public-client-id",
            "GMAIL_CLIENT_SECRET": "server-secret",
            "GMAIL_REDIRECT_URI": "http://127.0.0.1:8000/api/integrations/gmail/callback/",
            "FRONTEND_URL": "http://127.0.0.1:5173",
        }):
            denied = self.client.get("/api/integrations/gmail/callback/?error=access_denied")
            self.assertEqual(denied.status_code, 302)
            self.assertEqual(denied["Location"], "http://127.0.0.1:5173/?gmail=denied&gmail_reason=consent_denied#profile")

    def test_gmail_send_only_uses_the_authenticated_users_connection(self):
        from unittest.mock import MagicMock

        mock_service = MagicMock()
        mock_service.users.return_value.messages.return_value.send.return_value.execute.return_value = {
            "id": "sent-message-id"
        }
        with patch("integrations.gmail.views._gmail_credentials", return_value=(
            {"account_email": "asha.gmail@example.com"}, object()
        )), patch("integrations.gmail.views.build", return_value=mock_service):
            response = self.request("post", "/api/integrations/gmail/send/", "sales-token", {
                "to": "customer@example.com", "subject": "Follow up", "body": "Hello",
            })
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["sent"])
        self.assertEqual(response.json()["message_id"], "sent-message-id")
        call = mock_service.users.return_value.messages.return_value.send.call_args.kwargs
        self.assertEqual(call["userId"], "me")
        mime = message_from_bytes(base64.urlsafe_b64decode(call["body"]["raw"]))
        self.assertEqual(mime["From"], "asha.gmail@example.com")

    def test_gmail_send_typeerror_returns_json_and_logs_without_credentials(self):
        with patch("integrations.gmail.views._gmail_credentials", return_value=(
            {"account_email": "asha.gmail@example.com", "access_token": "never-log-this"}, object()
        )), patch("integrations.gmail.views.build", side_effect=TypeError("client signature changed")):
            with self.assertLogs("integrations.gmail.views", level="ERROR") as captured:
                response = self.request("post", "/api/integrations/gmail/send/", "sales-token", {
                    "to": "customer@example.com", "subject": "Follow up", "body": "Hello",
                })
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response["Content-Type"], "application/json")
        self.assertIn("Gmail sending failed in the backend", response.json()["detail"])
        self.assertNotIn("never-log-this", "\n".join(captured.output))

    def test_gmail_credentials_use_google_auth_compatible_utc_expiry(self):
        from integrations.gmail import views as gmail_views

        stored = {
            "access_token": "access-value", "refresh_token": "refresh-value",
            "expires_at": int(time.time()) + 3600, "account_email": "asha.gmail@example.com",
        }
        with patch.dict(os.environ, {
            "GMAIL_CLIENT_ID": "client-id", "GMAIL_CLIENT_SECRET": "client-secret",
            "GMAIL_REDIRECT_URI": "http://127.0.0.1:8000/api/integrations/gmail/callback/",
        }), patch("integrations.gmail.views.get_gmail_credentials", return_value=stored):
            result = gmail_views._gmail_credentials(self.salesperson["User ID"])

        self.assertIsNotNone(result)
        self.assertIsNone(result[1].expiry.tzinfo)
        self.assertTrue(result[1].valid)

    def test_gmail_refresh_persists_aware_expiry_as_utc_epoch(self):
        from integrations.gmail import views as gmail_views
        from google.oauth2.credentials import Credentials

        stored = {
            "access_token": "expired-access", "refresh_token": "refresh-value",
            "expires_at": int(time.time()) - 60, "account_email": "asha.gmail@example.com",
        }

        def refresh(credentials, _request):
            credentials.token = "new-access"
            credentials.expiry = datetime.now(timezone.utc) + timedelta(hours=1)

        with patch.dict(os.environ, {
            "GMAIL_CLIENT_ID": "client-id", "GMAIL_CLIENT_SECRET": "client-secret",
            "GMAIL_REDIRECT_URI": "http://127.0.0.1:8000/api/integrations/gmail/callback/",
        }), patch("integrations.gmail.views.get_gmail_credentials", return_value=stored), \
             patch("integrations.gmail.views.put_gmail_credentials") as save, \
             patch.object(Credentials, "refresh", refresh):
            result = gmail_views._gmail_credentials(self.salesperson["User ID"])

        self.assertIsNotNone(result)
        self.assertGreater(stored["expires_at"], int(time.time()))
        self.assertEqual(stored["access_token"], "new-access")
        save.assert_called_once()

    def test_whatsapp_number_alone_is_not_reported_as_a_connection(self):
        saved = self.request("put", "/api/profile/", "sales-token", {
            "contact_email": "", "contact_number": "+919876543210",
        })
        self.assertEqual(saved.status_code, 200)
        self.assertFalse(saved.json()["whatsapp_connected"])

    def test_whatsapp_embedded_signup_requires_a_six_digit_registration_pin(self):
        with patch.dict(os.environ, {"META_APP_ID": "meta-app", "META_APP_SECRET": "meta-secret"}), \
             patch("integrations.whatsapp.views._graph_request") as graph_request:
            response = self.request("post", "/api/integrations/whatsapp/connect/", "sales-token", {
                "code": "one-time-code", "waba_id": "123456789", "phone_number_id": "1234567890",
            })
        self.assertEqual(response.status_code, 400)
        self.assertIn("six-digit", response.json()["detail"])
        graph_request.assert_not_called()

    def test_whatsapp_connection_metadata_rejects_a_number_owned_by_another_employee(self):
        from types import SimpleNamespace
        from rest_framework.exceptions import ValidationError
        from integrations.whatsapp.views import _save_connection_metadata
        self.repo.insert("WhatsAppConnections", {
            "Firebase UID": "uid-admin", "Employee ID": self.admin["User ID"],
            "Employee Name": "Morgan Admin", "Phone Number": "+1 555 0100",
            "Phone Number ID": "1234567890", "WABA ID": "123456789",
            "Connection Status": "CONNECTED",
        })
        employee = SimpleNamespace(id=self.salesperson["User ID"], firebase_uid="uid-sales", name="Asha Patel")
        with self.assertRaises(ValidationError):
            _save_connection_metadata(employee, {
                "phone_number": "+1 555 0100", "phone_number_id": "1234567890",
                "waba_id": "123456789", "connected_at": "now",
            })

    def test_whatsapp_connection_list_is_admin_only_and_contains_no_credentials(self):
        self.repo.insert("WhatsAppConnections", {
            "Firebase UID": "uid-sales", "Employee ID": self.salesperson["User ID"],
            "Employee Name": "Asha Patel", "Phone Number": "+1 555 0100",
            "Phone Number ID": "1234567890", "WABA ID": "123456789",
            "Connection Status": "CONNECTED", "Connected At": "2026-01-01T00:00:00+00:00",
        })
        admin_response = self.request("get", "/api/integrations/whatsapp/connections/", "admin-token")
        self.assertEqual(admin_response.status_code, 200)
        self.assertEqual(admin_response.json()[0]["employee_id"], self.salesperson["User ID"])
        self.assertNotIn("access_token", admin_response.content.decode())
        salesperson_response = self.request("get", "/api/integrations/whatsapp/connections/", "sales-token")
        self.assertEqual(salesperson_response.status_code, 403)

    def test_whatsapp_disconnect_revokes_meta_token_before_removing_local_connection(self):
        from integrations.secure_store import token_store
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {
            "OAUTH_TOKEN_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
            "OAUTH_TOKEN_STORE_FILE": str(Path(directory) / "tokens.enc"),
            "META_APP_ID": "meta-app", "META_APP_SECRET": "meta-secret",
        }), patch("integrations.whatsapp.views._graph_request", return_value={"success": True}) as graph_request:
            token_store.put(self.salesperson["User ID"], "whatsapp", {
                "access_token": "private-token", "phone_number_id": "1234567890",
                "waba_id": "123456789", "phone_number": "+1 555 0100",
            })
            self.repo.update("Users", self.salesperson["User ID"], {"WhatsApp Connected": "TRUE"})
            connection = self.repo.insert("WhatsAppConnections", {
                "Firebase UID": "uid-sales", "Employee ID": self.salesperson["User ID"],
                "Employee Name": "Asha Patel", "Phone Number": "+1 555 0100",
                "Phone Number ID": "1234567890", "WABA ID": "123456789",
                "Connection Status": "CONNECTED",
            })
            response = self.request("post", "/api/integrations/whatsapp/disconnect/", "sales-token", {})
            self.assertEqual(response.status_code, 200)
            self.assertIsNone(token_store.get(self.salesperson["User ID"], "whatsapp"))
            graph_request.assert_called_once()
            self.assertEqual(graph_request.call_args.kwargs["method"], "DELETE")
            self.assertEqual(self.repo.find("WhatsAppConnections")[0]["Connection Status"], "DISCONNECTED")
            self.assertEqual(self.repo.find("Users", **{"User ID": self.salesperson["User ID"]})[0]["WhatsApp Connected"], "FALSE")

    def test_legacy_whatsapp_sheet_messages_are_not_replayed_by_crm_history_api(self):
        lead = self.repo.insert("Leads", {"Company Name": "Casey Co", "Phone": "15551234567",
                                           "Assigned Salesperson": self.salesperson["User ID"]})
        for channel in ("whatsapp", "email"):
            self.repo.insert("Conversations", {"Lead ID": lead["Lead ID"], "Channel": channel,
                "Direction": "outbound", "Message": f"old {channel} body", "Sent By": self.salesperson["User ID"]})
        all_rows = self.request("get", "/api/conversations/", "sales-token")
        lead_rows = self.request("get", f"/api/conversations/?lead_id={lead['Lead ID']}", "sales-token")
        self.assertEqual([row["Channel"] for row in all_rows.json()], ["email"])
        self.assertEqual([row["Channel"] for row in lead_rows.json()], ["email"])
        self.assertEqual(len(self.repo.find("Conversations")), 2)  # preserved, not deleted

    def test_whatsapp_embedded_signup_exchanges_and_verifies_before_marking_connected(self):
        responses = [
            {"access_token": "meta-access-secret", "expires_in": 3600},
            {"data": {"is_valid": True, "app_id": "meta-app-id",
                       "scopes": ["business_management", "whatsapp_business_management",
                                 "whatsapp_business_messaging"],
                       "expires_at": 1999999999}},
            {"data": [{"id": "1234567890", "display_phone_number": "+1 555 0100",
                       "verified_name": "Sigma CapSeal", "is_on_biz_app": False,
                       "platform_type": "CLOUD_API"}]},
            {"success": True},
            {"success": True},
        ]
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {
            "OAUTH_TOKEN_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
            "OAUTH_TOKEN_STORE_FILE": str(Path(directory) / "tokens.enc"),
            "META_APP_ID": "meta-app-id",
            "META_APP_SECRET": "meta-server-secret",
            "META_GRAPH_API_VERSION": "v26.0",
        }), patch("integrations.whatsapp.views._graph_request", side_effect=responses) as graph_request:
            from integrations.secure_store import token_store
            signup_state = "A" * 43
            token_store.save_state(self.salesperson["User ID"], "whatsapp_embedded_signup", signup_state)
            response = self.request("post", "/api/integrations/whatsapp/connect/", "sales-token", {
                "code": "one-time-code", "waba_id": "123456789", "phone_number_id": "1234567890",
                "registration_pin": "260481", "state": signup_state,
            })
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.json()["connected"])
            self.assertNotIn("meta-access-secret", response.content.decode("utf-8"))
            status = self.request("get", "/api/profile/", "sales-token")
            self.assertTrue(status.json()["whatsapp_connected"])
            self.assertEqual(status.json()["whatsapp_phone_number"], "+1 555 0100")
            row = self.repo.find("Users", **{"User ID": self.salesperson["User ID"]})[0]
            self.assertEqual(row["WhatsApp Connected"], "TRUE")
            connections = self.repo.find("WhatsAppConnections")
            self.assertEqual(len(connections), 1)
            self.assertEqual(connections[0]["Firebase UID"], "uid-sales")
            self.assertEqual(connections[0]["Employee ID"], self.salesperson["User ID"])
            self.assertEqual(connections[0]["Connection Status"], "CONNECTED")
            self.assertNotIn("access_token", connections[0])
            self.assertNotIn("registration_pin", connections[0])
            registration = graph_request.call_args_list[3]
            self.assertEqual(registration.args[1], "1234567890/register")
            self.assertEqual(registration.kwargs["data"]["pin"], "260481")
        self.assertEqual(graph_request.call_count, 5)

    def test_whatsapp_coexistence_requires_meta_confirmation_and_preserves_existing_connection(self):
        from integrations.secure_store import token_store
        responses = [
            {"access_token": "new-access", "expires_in": 3600},
            {"data": {"is_valid": True, "app_id": "meta-app-id",
                       "scopes": ["business_management", "whatsapp_business_management",
                                  "whatsapp_business_messaging"]}},
            {"data": [{"id": "1234567890", "display_phone_number": "+1 555 0100",
                       "verified_name": "Sigma", "is_on_biz_app": False, "platform_type": "CLOUD_API"}]},
        ]
        previous = {"access_token": "old-encrypted-value", "waba_id": "old-waba",
                    "phone_number_id": "1234567890"}
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {
            "OAUTH_TOKEN_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
            "OAUTH_TOKEN_STORE_FILE": str(Path(directory) / "tokens.enc"),
            "META_APP_ID": "meta-app-id", "META_APP_SECRET": "meta-server-secret",
            "META_GRAPH_API_VERSION": "v27.0",
        }), patch("integrations.whatsapp.views._graph_request", side_effect=responses):
            token_store.save_state(self.salesperson["User ID"], "whatsapp_embedded_signup", "B" * 43)
            token_store.put(self.salesperson["User ID"], "whatsapp", previous)
            response = self.request("post", "/api/integrations/whatsapp/connect/", "sales-token", {
                "code": "one-time-code", "waba_id": "123456789", "phone_number_id": "1234567890",
                "coexistence_requested": True, "registration_pin": "260481", "state": "B" * 43,
            })
            self.assertEqual(response.status_code, 400)
            self.assertEqual(token_store.get(self.salesperson["User ID"], "whatsapp"), previous)

    def test_whatsapp_webhook_get_verification(self):
        with patch.dict(os.environ, {"META_WEBHOOK_VERIFY_TOKEN": "verify-value"}):
            response = self.client.get("/api/integrations/whatsapp/webhook/?hub.mode=subscribe&hub.verify_token=verify-value&hub.challenge=abc123")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b"abc123")

    def test_whatsapp_embedded_signup_session_log_keeps_only_safe_diagnostics(self):
        import hashlib
        payload = {"event": "ERROR", "session_id": "meta-session-private", "current_step": "PHONE_NUMBER_SETUP",
                   "error_code": 524126, "error_message": "do not log customer text", "phone_number_id": "1234567890"}
        with self.assertLogs("integrations.whatsapp.views", level="INFO") as captured:
            response = self.request("post", "/api/integrations/whatsapp/session-log/", "sales-token", payload)
        self.assertEqual(response.status_code, 200)
        output = "\n".join(captured.output)
        self.assertIn("event=ERROR", output)
        self.assertIn("step=PHONE_NUMBER_SETUP", output)
        self.assertIn("error_code=524126", output)
        self.assertIn(hashlib.sha256(b"meta-session-private").hexdigest()[:12], output)
        self.assertNotIn("meta-session-private", output)
        self.assertNotIn("do not log customer text", output)
        self.assertNotIn("1234567890", output)
        self.assertEqual(self.repo.find("Conversations"), [])

    def test_whatsapp_session_log_rejects_unrecognized_events(self):
        response = self.request("post", "/api/integrations/whatsapp/session-log/", "sales-token", {
            "event": "UNRECOGNIZED", "session_id": "ignored",
        })
        self.assertEqual(response.status_code, 400)

    def test_whatsapp_send_uses_authenticated_users_phone_without_persisting_message(self):
        from unittest.mock import MagicMock
        lead = self.repo.insert("Leads", {"Company Name": "Casey Co", "Phone": "+1 555 123 4567",
                                           "Email": "casey@example.com",
                                           "Assigned Salesperson": self.salesperson["User ID"]})
        response_obj = MagicMock()
        response_obj.__enter__.return_value.read.return_value = b'{"messages":[{"id":"wamid-sent"}]}'
        stored = {"phone_number_id": "sales-number", "access_token": "private-value",
                  "expires_at": int(time.time()) + 600}
        before = len(self.repo.find("Conversations"))
        with patch("integrations.whatsapp.views.token_store.get", return_value=stored), \
             patch("integrations.whatsapp.views._meta_config", return_value=("app", "secret", "v27.0")), \
             patch("integrations.whatsapp.views.urlopen", return_value=response_obj) as send, \
             patch("integrations.whatsapp.live.publish") as publish:
            result = self.request("post", "/api/integrations/whatsapp/send/", "sales-token", {
                "lead_id": lead["Lead ID"], "text": "Hello Casey",
            })
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["message_id"], "wamid-sent")
        self.assertIn("sales-number/messages", send.call_args.args[0].full_url)
        import json
        sent_payload = json.loads(send.call_args.args[0].data)
        self.assertEqual(sent_payload["type"], "text")
        self.assertEqual(sent_payload["text"]["body"], "Hello Casey")
        self.assertEqual(len(self.repo.find("Conversations")), before)
        publish.assert_called_once()

    def test_whatsapp_webhook_incoming_and_read_status_are_signature_checked_and_deduplicated(self):
        import hashlib
        import hmac
        import json
        from integrations.whatsapp.live import _recent_events
        _recent_events.clear()
        body = json.dumps({"entry": [{"changes": [{"field": "messages", "value": {
            "metadata": {"phone_number_id": "connected-number"},
            "contacts": [{"wa_id": "15551234567", "profile": {"name": "Casey Customer"}}],
            "messages": [{"id": "wamid-inbound", "from": "15551234567", "timestamp": "1700000000",
                          "type": "text", "text": {"body": "Need a quotation"}}],
            "statuses": [{"id": "wamid-outbound", "status": "read", "timestamp": "1700000001"}],
        }}]}]}).encode()
        secret = "meta-webhook-secret"
        signature = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        from integrations.whatsapp.live import _recent_events
        _recent_events.clear()
        with patch.dict(os.environ, {"META_APP_SECRET": secret}), \
             patch("integrations.whatsapp.views._user_for_phone", return_value=(self.salesperson["User ID"], {})), \
             patch("integrations.whatsapp.live.publish") as publish:
            bad = self.client.post("/api/integrations/whatsapp/webhook/", body,
                                   content_type="application/json", HTTP_X_HUB_SIGNATURE_256="sha256=invalid")
            self.assertEqual(bad.status_code, 403)
            good = self.client.post("/api/integrations/whatsapp/webhook/", body,
                                    content_type="application/json", HTTP_X_HUB_SIGNATURE_256=signature)
            self.assertEqual(good.status_code, 200)
            again = self.client.post("/api/integrations/whatsapp/webhook/", body,
                                     content_type="application/json", HTTP_X_HUB_SIGNATURE_256=signature)
            self.assertEqual(again.status_code, 200)
        self.assertEqual(publish.call_count, 2)
        self.assertEqual(publish.call_args_list[0].args[0], self.salesperson["User ID"])
        self.assertEqual(publish.call_args_list[0].args[1]["text"], "Need a quotation")
        self.assertEqual(publish.call_args_list[1].args[1]["status"], "read")
        self.assertEqual(self.repo.find("Conversations"), [])

    def test_whatsapp_coexistence_echo_is_session_only_outbound_event(self):
        import hashlib
        import hmac
        import json
        body = json.dumps({"entry": [{"changes": [{"field": "smb_message_echoes", "value": {
            "metadata": {"phone_number_id": "connected-number"},
            "message_echoes": [{"id": "wamid-echo", "to": "15551234567", "timestamp": "1700000002",
                                "type": "text", "text": {"body": "Sent from WhatsApp Business app"}}],
        }}]}]}).encode()
        signature = "sha256=" + hmac.new(b"meta-webhook-secret", body, hashlib.sha256).hexdigest()
        with patch.dict(os.environ, {"META_APP_SECRET": "meta-webhook-secret"}), \
             patch("integrations.whatsapp.views._user_for_phone", return_value=(self.salesperson["User ID"], {})), \
             patch("integrations.whatsapp.live.publish") as publish:
            response = self.client.post("/api/integrations/whatsapp/webhook/", body,
                                        content_type="application/json", HTTP_X_HUB_SIGNATURE_256=signature)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(publish.call_args.args[1]["direction"], "outbound")
        self.assertEqual(publish.call_args.args[1]["text"], "Sent from WhatsApp Business app")
        self.assertEqual(self.repo.find("Conversations"), [])
