import os
import time
from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase
from firebase_admin import auth as firebase_auth

from authentication.auth import AuthServiceUnavailable, _ensure_firebase_app, verify_token
from integrations.google_sheets.repository import SheetRepository, SheetsError

from .test_sheets import FakeSheets


class AuthFlowTest(SimpleTestCase):
    def setUp(self):
        self.repo = SheetRepository(FakeSheets(), "test")
        self.repo.setup()
        for p in (
            patch("integrations.google_sheets.client.get_repository", return_value=self.repo),
            patch.dict(os.environ, {"ADMIN_EMAIL": "admin@x.com"}),
        ):
            p.start()
            self.addCleanup(p.stop)

    def test_firebase_initializes_from_environment_json(self):
        app_registry = {}
        cert = MagicMock(project_id="sigma-crm-login")

        def initialize(certificate):
            app_registry["[DEFAULT]"] = MagicMock(project_id=certificate.project_id)

        with patch("authentication.auth.firebase_admin._apps", app_registry), \
             patch.dict(os.environ, {
                 "FIREBASE_SERVICE_ACCOUNT_JSON": '{"project_id":"sigma-crm-login"}',
                 "FIREBASE_SERVICE_ACCOUNT_FILE": "missing-firebase-key.json",
                 "FIREBASE_PROJECT_ID": "sigma-crm-login",
             }), \
             patch("authentication.auth.credentials.Certificate", return_value=cert) as certificate, \
             patch("authentication.auth.firebase_admin.initialize_app", side_effect=initialize) as initialize_app:
            _ensure_firebase_app()

        certificate.assert_called_once_with({"project_id": "sigma-crm-login"})
        initialize_app.assert_called_once_with(cert)

    def test_firebase_local_file_fallback_is_preserved(self):
        app_registry = {}
        cert = MagicMock(project_id="sigma-crm-login")
        with patch("authentication.auth.firebase_admin._apps", app_registry), \
             patch.dict(os.environ, {
                 "FIREBASE_SERVICE_ACCOUNT_JSON": "",
                 "FIREBASE_SERVICE_ACCOUNT_FILE": "firebase-key.json",
                 "FIREBASE_PROJECT_ID": "sigma-crm-login",
             }), \
             patch("authentication.auth.Path.is_file", return_value=True), \
             patch("authentication.auth.credentials.Certificate", return_value=cert) as certificate, \
             patch("authentication.auth.firebase_admin.initialize_app") as initialize_app:
            _ensure_firebase_app()

        self.assertTrue(str(certificate.call_args.args[0]).endswith("firebase-key.json"))
        initialize_app.assert_called_once_with(cert)

    def test_invalid_firebase_json_returns_safe_configuration_error(self):
        with patch("authentication.auth.firebase_admin._apps", {}), \
             patch.dict(os.environ, {"FIREBASE_SERVICE_ACCOUNT_JSON": "{invalid-json"}):
            with self.assertRaises(AuthServiceUnavailable):
                _ensure_firebase_app()

    def test_repeated_firebase_initialization_reuses_existing_app(self):
        app = MagicMock(project_id="sigma-crm-login")
        app_registry = {"[DEFAULT]": app}
        with patch("authentication.auth.firebase_admin._apps", app_registry), \
             patch.dict(os.environ, {"FIREBASE_PROJECT_ID": "sigma-crm-login"}), \
             patch("authentication.auth.firebase_admin.get_app", return_value=app), \
             patch("authentication.auth.firebase_admin.initialize_app") as initialize_app:
            _ensure_firebase_app()
            _ensure_firebase_app()
        initialize_app.assert_not_called()

    def test_verify_token_uses_clock_skew_tolerance(self):
        with patch("authentication.auth.firebase_admin._apps", [object()]), \
             patch("authentication.auth.firebase_auth.verify_id_token", return_value={"uid": "u1"}) as mock_verify:
            claims = verify_token("tok-123")
        self.assertEqual(claims["uid"], "u1")
        mock_verify.assert_called_once_with("tok-123", clock_skew_seconds=60)

    def test_verify_token_recovers_when_host_clock_lags_google_over_60s(self):
        fake_app = MagicMock(project_id="sigma-crm-login")
        now_local = time.time()
        google_now = now_local + 120  # host clock 120s behind Google
        valid_claims = {
            "aud": "sigma-crm-login",
            "iss": "https://securetoken.google.com/sigma-crm-login",
            "sub": "uid-admin",
            "iat": int(google_now) - 10,
            "exp": int(google_now) + 3590,
            "auth_time": int(google_now) - 10,
        }
        with patch("authentication.auth.firebase_admin._apps", [fake_app]), \
             patch("authentication.auth.firebase_admin.get_app", return_value=fake_app), \
             patch(
                 "authentication.auth.firebase_auth.verify_id_token",
                 side_effect=firebase_auth.InvalidIdTokenError("Token used too early"),
             ), \
             patch("authentication.auth._get_google_utc_now", return_value=google_now), \
             patch("authentication.auth.google_jwt.decode_header", return_value={"kid": "k1", "alg": "RS256"}), \
             patch("authentication.auth.google_jwt.decode", return_value=valid_claims), \
             patch("authentication.auth.google_id_token.verify_token", return_value=dict(valid_claims)):
            claims = verify_token("tok-skewed")
        self.assertEqual(claims["uid"], "uid-admin")

    def test_verify_token_checks_google_clock_even_when_host_offset_is_within_tolerance(self):
        fake_app = MagicMock(project_id="sigma-crm-login")
        now_local = time.time()
        google_now = now_local + 30
        valid_claims = {
            "aud": "sigma-crm-login",
            "iss": "https://securetoken.google.com/sigma-crm-login",
            "sub": "uid-admin",
            "iat": int(google_now) - 10,
            "exp": int(google_now) + 3590,
            "auth_time": int(google_now) - 10,
        }
        with patch("authentication.auth.firebase_admin._apps", [fake_app]), \
             patch("authentication.auth.firebase_admin.get_app", return_value=fake_app), \
             patch(
                 "authentication.auth.firebase_auth.verify_id_token",
                 side_effect=firebase_auth.InvalidIdTokenError("Token used too early"),
             ), \
             patch("authentication.auth._get_google_utc_now", return_value=google_now), \
             patch("authentication.auth.google_jwt.decode_header", return_value={"kid": "k1", "alg": "RS256"}), \
             patch("authentication.auth.google_jwt.decode", return_value=valid_claims), \
             patch("authentication.auth.google_id_token.verify_token", return_value=dict(valid_claims)) as verify:
            claims = verify_token("tok-small-skew")
        self.assertEqual(claims["uid"], "uid-admin")
        verify.assert_called_once()

    def test_verify_token_still_rejects_expired_token_against_google_clock(self):
        fake_app = MagicMock(project_id="sigma-crm-login")
        now_local = time.time()
        google_now = now_local + 120
        expired_claims = {
            "aud": "sigma-crm-login",
            "iss": "https://securetoken.google.com/sigma-crm-login",
            "sub": "uid-admin",
            "iat": int(google_now) - 4000,
            "exp": int(google_now) - 120,
        }
        with patch("authentication.auth.firebase_admin._apps", [fake_app]), \
             patch("authentication.auth.firebase_admin.get_app", return_value=fake_app), \
             patch(
                 "authentication.auth.firebase_auth.verify_id_token",
                 side_effect=firebase_auth.InvalidIdTokenError("Token used too early"),
             ), \
             patch("authentication.auth._get_google_utc_now", return_value=google_now), \
             patch("authentication.auth.google_jwt.decode_header", return_value={"kid": "k1", "alg": "RS256"}), \
             patch("authentication.auth.google_jwt.decode", return_value=expired_claims), \
             patch("authentication.auth.google_id_token.verify_token", return_value=dict(expired_claims)):
            with self.assertRaises(firebase_auth.ExpiredIdTokenError):
                verify_token("tok-expired")

    def test_missing_or_empty_bearer_token_returns_401(self):
        self.assertEqual(self.client.get("/api/auth/me/").status_code, 401)
        self.assertEqual(
            self.client.get("/api/auth/me/", headers={"Authorization": "Bearer "}).status_code,
            401,
        )
        self.assertEqual(
            self.client.get("/api/auth/me/", headers={"Authorization": "Bearer undefined"}).status_code,
            401,
        )
        self.assertEqual(
            self.client.get("/api/auth/me/", headers={"Authorization": "Bearer null"}).status_code,
            401,
        )

    def test_expired_and_invalid_tokens_return_401(self):
        with patch(
            "authentication.auth.verify_token",
            side_effect=firebase_auth.ExpiredIdTokenError("Token expired", None),
        ):
            res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer expired"})
        self.assertEqual(res.status_code, 401)
        self.assertEqual(res.json()["detail"], "Login expired or invalid. Please log in again.")

        with patch(
            "authentication.auth.verify_token",
            side_effect=firebase_auth.InvalidIdTokenError("Token used too early"),
        ):
            res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer bad"})
        self.assertEqual(res.status_code, 401)

    def test_certificate_fetch_error_returns_503(self):
        with patch(
            "authentication.auth.verify_token",
            side_effect=firebase_auth.CertificateFetchError("Network timeout", None),
        ):
            res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer any"})
        self.assertEqual(res.status_code, 503)

    def test_missing_firebase_configuration_returns_safe_503(self):
        with patch("authentication.auth.firebase_admin._apps", {}), \
             patch.dict(os.environ, {"FIREBASE_SERVICE_ACCOUNT_JSON": "",
                                     "FIREBASE_SERVICE_ACCOUNT_FILE": "missing-firebase-key.json"}):
            res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer valid-shaped-token"})
        self.assertEqual(res.status_code, 503)
        self.assertIn("service-account configuration is missing or invalid", res.json()["detail"])
        self.assertNotIn("missing-firebase-key.json", res.json()["detail"])

    def test_google_sheets_unavailable_returns_503_for_authenticated_request(self):
        with patch("authentication.auth.verify_token", return_value={
            "uid": "uid-admin", "email": "admin@x.com", "email_verified": True,
        }), patch("integrations.google_sheets.client.get_repository", side_effect=SheetsError("Google Sheets unavailable.")):
            res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer valid"})
        self.assertEqual(res.status_code, 503)

    def test_admin_and_salesperson_me_and_role_isolation(self):
        def fake_claims(token):
            return {
                "uid": f"uid-{token}",
                "email": f"{token}@x.com",
                "email_verified": token != "unverified",
            }

        with patch("authentication.auth.verify_token", side_effect=fake_claims):
            admin_res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer admin"})
            self.assertEqual(admin_res.status_code, 200)
            self.assertEqual(admin_res.json()["role"], "Admin")

            # Repeat sign-in preserves existing Admin role and User ID
            admin_again = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer admin"})
            self.assertEqual(admin_again.status_code, 200)
            self.assertEqual(admin_again.json()["id"], admin_res.json()["id"])
            self.assertEqual(admin_again.json()["role"], "Admin")

            # Admin adds salesperson
            created = self.client.post(
                "/api/users/",
                {"name": "Asha", "email": "asha@x.com", "role": "Salesperson"},
                content_type="application/json",
                headers={"Authorization": "Bearer admin"},
            )
            self.assertEqual(created.status_code, 201)

            # Duplicate email rejected
            dup = self.client.post(
                "/api/users/",
                {"name": "Asha Dup", "email": "ASHA@x.com", "role": "Admin"},
                content_type="application/json",
                headers={"Authorization": "Bearer admin"},
            )
            self.assertEqual(dup.status_code, 409)

            # Pre-provisioned salesperson links Firebase UID on verified login without elevating role
            sales_res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer asha"})
            self.assertEqual(sales_res.status_code, 200)
            self.assertEqual(sales_res.json()["role"], "Salesperson")

            # Unprovisioned user cannot self-register for Admin or workspace access
            outsider_res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer outsider"})
            self.assertEqual(outsider_res.status_code, 403)

            # Unverified user blocked
            unverified_res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer unverified"})
            self.assertEqual(unverified_res.status_code, 403)

    def test_existing_admin_not_downgraded_and_mismatched_uid_rejected(self):
        admin_row = self.repo.insert(
            "Users",
            {"Name": "Primary Admin", "Email": "admin@x.com", "Role": "Admin", "Active": "TRUE"},
            unique=["Email"],
        )

        def claims_first(token):
            return {"uid": "uid-original", "email": "admin@x.com", "email_verified": True}

        def claims_other(token):
            return {"uid": "uid-different", "email": "admin@x.com", "email_verified": True}

        with patch("authentication.auth.verify_token", side_effect=claims_first):
            res = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer t1"})
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.json()["id"], admin_row["User ID"])
            self.assertEqual(res.json()["role"], "Admin")

        with patch("authentication.auth.verify_token", side_effect=claims_other):
            res_other = self.client.get("/api/auth/me/", headers={"Authorization": "Bearer t2"})
            self.assertEqual(res_other.status_code, 403)
