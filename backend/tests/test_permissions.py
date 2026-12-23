import os
from unittest.mock import patch

from django.test import SimpleTestCase

from integrations.google_sheets.repository import SheetRepository

from .test_sheets import FakeSheets


class PermissionTest(SimpleTestCase):
    def setUp(self):
        self.repo = SheetRepository(FakeSheets(), "test")
        self.repo.setup()

        def claims(token):  # token "asha" means asha@x.com
            return {"uid": token, "email": f"{token}@x.com", "email_verified": token != "fake"}

        for p in (patch("integrations.google_sheets.client.get_repository", return_value=self.repo),
                  patch("authentication.auth.verify_token", side_effect=claims),
                  patch.dict(os.environ, {"ADMIN_EMAIL": "boss@x.com"})):
            p.start()
            self.addCleanup(p.stop)

    def call(self, who, url, method="get", data=None):
        return getattr(self.client, method)(url, data, content_type="application/json",
                                            headers={"Authorization": f"Bearer {who}"}) \
            if method != "get" else self.client.get(url, headers={"Authorization": f"Bearer {who}"})

    def add(self, name):
        return self.call("boss", "/api/users/", "post", {"name": name, "email": f"{name}@x.com"}).json()

    def test_no_token(self):
        self.assertEqual(self.client.get("/api/leads/").status_code, 401)

    def test_unknown_and_unverified_are_blocked(self):
        self.assertEqual(self.call("stranger", "/api/auth/me/").status_code, 403)
        self.assertEqual(self.call("fake", "/api/auth/me/").status_code, 403)

    def test_salesperson_sees_only_own_leads(self):
        asha, ravi = self.add("asha"), self.add("ravi")
        mine = self.repo.insert("Leads", {"Company Name": "A", "Assigned Salesperson": asha["id"]})
        other = self.repo.insert("Leads", {"Company Name": "B", "Assigned Salesperson": ravi["id"]})
        self.assertEqual([l["Lead ID"] for l in self.call("asha", "/api/leads/").json()],
                         [mine["Lead ID"]])
        self.assertEqual(self.call("asha", f"/api/leads/{other['Lead ID']}/").status_code, 404)
        self.assertEqual(len(self.call("boss", "/api/leads/").json()), 2)
        self.assertEqual(self.call("asha", "/api/users/").status_code, 403)

    def test_disabled_user(self):
        asha = self.add("asha")
        self.call("boss", f"/api/users/{asha['id']}/", "patch", {"active": False})
        self.assertEqual(self.call("asha", "/api/auth/me/").status_code, 403)
