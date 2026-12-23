from django.test import SimpleTestCase

from integrations.google_sheets.repository import (DuplicateRecord, EditConflict, SheetRepository,
                                                   SheetsError)
from integrations.google_sheets.schema import TABS


class Call:
    def __init__(self, fn):
        self.fn = fn

    def execute(self, num_retries=0):
        return self.fn()


class FakeSheets:
    """In-memory stand-in, so tests never touch a real Sheet."""

    def __init__(self):
        self.tabs = {"Sheet1": []}

    def spreadsheets(self):
        return self

    def values(self):
        return Values(self.tabs)

    def get(self, spreadsheetId):
        return Call(lambda: {"sheets": [{"properties": {"title": t}} for t in self.tabs]})

    def batchUpdate(self, spreadsheetId, body):
        return Call(lambda: [self.tabs.setdefault(r["addSheet"]["properties"]["title"], [])
                             for r in body["requests"]])


class Values:
    def __init__(self, tabs):
        self.tabs = tabs

    def get(self, spreadsheetId, range):
        return Call(lambda: {"values": [list(r) for r in self.tabs[range]]})

    def append(self, spreadsheetId, range, body, **kwargs):
        return Call(lambda: self.tabs[range].extend(body["values"]))

    def update(self, spreadsheetId, range, body, **kwargs):
        def write():
            tab, cell = range.split("!")
            if cell == "M1:N1":
                self.tabs[tab][0][12:14] = body["values"][0]
                return
            index = int(cell[1:]) - 1
            self.tabs[tab][index:index + 1] = body["values"]
        return Call(write)


class RepositoryTest(SimpleTestCase):
    def setUp(self):
        self.fake = FakeSheets()
        self.repo = SheetRepository(self.fake, "test")
        self.repo.setup()

    def test_setup_is_safe_to_repeat(self):
        self.repo.insert("Leads", {"Company Name": "A"})
        self.repo.setup()
        self.assertEqual(self.fake.tabs["Leads"][0], TABS["Leads"])
        self.assertEqual(len(self.fake.tabs["Leads"]), 2)

    def test_insert_find_update(self):
        lead = self.repo.insert("Leads", {"Company Name": "A", "Lead Status": "Open"})
        self.repo.update("Leads", lead["Lead ID"], {"Lead Status": "Won"})
        self.assertEqual(len(self.repo.find("Leads", **{"Lead Status": "Won"})), 1)

    def test_duplicate(self):
        self.repo.insert("Users", {"Email": "a@x.com"}, unique=["Email"])
        with self.assertRaises(DuplicateRecord):
            self.repo.insert("Users", {"Email": "A@X.com "}, unique=["Email"])

    def test_edit_conflict(self):
        lead = self.repo.insert("Leads", {"Company Name": "A"})
        with self.assertRaises(EditConflict):
            self.repo.update("Leads", lead["Lead ID"], {"Location": "Pune"}, "old-time")

    def test_unknown_column(self):
        with self.assertRaises(SheetsError):
            self.repo.insert("Leads", {"Wrong": 1})

    def test_users_profile_headers_are_added_without_rewriting_existing_rows(self):
        old_headers = TABS["Users"][:8]
        old_user = ["USR-OLD", "firebase-uid", "Asha", "asha@example.com", "Salesperson",
                    "TRUE", "created", "updated"]
        self.fake.tabs["Users"] = [old_headers, old_user]
        repo = SheetRepository(self.fake, "test")

        report = repo.setup()

        self.assertIn("Users: compatible headers normalized/appended", report)
        self.assertEqual(self.fake.tabs["Users"][0], TABS["Users"])
        self.assertEqual(self.fake.tabs["Users"][1], old_user)
        self.assertEqual(repo.find("Users")[0]["User ID"], "USR-OLD")
        self.assertEqual(repo.find("Users")[0]["Contact Email"], "")

    def test_users_alias_headers_are_normalized_without_touching_user_rows(self):
        old_user = ["USR-OLD", "firebase-uid", "Asha", "asha@example.com", "Salesperson",
                    "TRUE", "created", "updated"]
        self.fake.tabs["Users"] = [["user_id", "firebase_uid", "name", "login_email", "role",
                                    "active", "created_at", "updated_at"], old_user]
        repo = SheetRepository(self.fake, "test")

        report = repo.setup()

        self.assertIn("Users: compatible headers normalized/appended", report)
        self.assertEqual(self.fake.tabs["Users"][0], TABS["Users"])
        self.assertEqual(self.fake.tabs["Users"][1], old_user)
        self.assertEqual(repo.find("Users")[0]["Role"], "Salesperson")

    def test_conversation_migration_updates_conversations_header_not_users(self):
        old_headers = TABS["Conversations"][:8]
        self.fake.tabs["Conversations"] = [old_headers, ["MSG-OLD", "LEAD-1", "email", "outbound", "Hi", "USR-1", "p1", "date"]]

        report = self.repo.setup()

        self.assertIn("Conversations: compatible headers normalized/appended", report)
        self.assertEqual(self.fake.tabs["Conversations"][0], TABS["Conversations"])
        self.assertEqual(len(self.fake.tabs["Conversations"][1]), 8)

    def test_recovers_known_conversations_header_displaced_into_users(self):
        user_rows = [
            ["USR-A", "firebase-a", "Asha", "asha@example.com", "Admin", "TRUE", "created", "updated"],
            ["USR-B", "firebase-b", "Bala", "bala@example.com", "Salesperson", "TRUE", "created", "updated"],
        ]
        self.fake.tabs["Users"] = [TABS["Conversations"], *[row.copy() for row in user_rows]]
        repo = SheetRepository(self.fake, "test")

        report = repo.setup()

        self.assertIn("Users: displaced Conversations header repaired; user rows preserved", report)
        self.assertEqual(self.fake.tabs["Users"][0], TABS["Users"])
        self.assertEqual(self.fake.tabs["Users"][1:], user_rows)
        self.assertEqual(repo.find("Users")[0]["Role"], "Admin")

    def test_blocks_known_header_repair_if_user_data_exists_after_column_l(self):
        self.fake.tabs["Users"] = [TABS["Conversations"], ["USR-A", "firebase-a", "Asha", "a@example.com",
                                   "Admin", "TRUE", "created", "updated", "", "", "", "", "keep"]]

        report = self.repo.setup()

        self.assertIn("Users: unsafe recovery blocked; data exists beyond column L", report)
        self.assertEqual(self.fake.tabs["Users"][0], TABS["Conversations"])
        self.assertEqual(self.fake.tabs["Users"][1][12], "keep")
