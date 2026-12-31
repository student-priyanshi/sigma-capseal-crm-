import threading
import time
import uuid
import logging
from datetime import datetime, timedelta, timezone

from google.auth.exceptions import GoogleAuthError
from googleapiclient.errors import HttpError

from .schema import ID_PREFIX, TABS

IST = timezone(timedelta(hours=5, minutes=30))
RETRIES = 5  # the Google library waits longer after each try
logger = logging.getLogger(__name__)


class SheetsError(Exception):
    pass


class DuplicateRecord(SheetsError):
    pass


class RecordNotFound(SheetsError):
    pass


class EditConflict(SheetsError):
    pass


def now():
    return datetime.now(IST).isoformat()


def _header_key(value):
    """Canonicalize known Users header spellings without changing column order."""
    key = " ".join(str(value).strip().replace("_", " ").split()).casefold()
    aliases = {
        "user id": "User ID", "userid": "User ID", "firebase uid": "Firebase UID",
        "firebase user id": "Firebase UID", "uid": "Firebase UID", "name": "Name",
        "email": "Email", "login email": "Email", "role": "Role", "active": "Active",
        "created at": "Created At", "updated at": "Updated At",
        "contact email": "Contact Email", "contact number": "Contact Number",
        "gmail connected": "Gmail Connected", "whatsapp connected": "WhatsApp Connected",
    }
    return aliases.get(key, str(value).strip())


class SheetRepository:
    """All Google Sheets reads and writes go through this class.

    The lock protects one running server process only. Use a single
    worker on Render; Google Sheets has no real transactions.
    """

    def __init__(self, service, sheet_id, ttl=30):
        self.api = service.spreadsheets()
        self.sheet_id = sheet_id
        self.ttl = ttl
        self.cache = {}
        self.lock = threading.RLock()

    def _run(self, request, retries=RETRIES):
        try:
            return request.execute(num_retries=retries)
        except HttpError as error:
            hints = {403: "Share the Sheet with the service account email (Editor) "
                          "and enable Google Sheets API.",
                     404: "Check GOOGLE_SHEET_ID.",
                     429: "Google Sheets limit reached. Wait one minute."}
            status = error.resp.status
            raise SheetsError(f"Google Sheets error {status}. {hints.get(status, '')}") from error
        except (GoogleAuthError, OSError, TimeoutError) as error:
            logger.warning("Google Sheets request failed; error_type=%s.", type(error).__name__)
            raise SheetsError("Google Sheets is temporarily unavailable. Please try again.") from error

    def _values(self, tab, fresh=False):
        cached = self.cache.get(tab)
        if not fresh and cached and time.monotonic() - cached[0] < self.ttl:
            return cached[1]
        result = self._run(self.api.values().get(spreadsheetId=self.sheet_id, range=tab))
        rows = result.get("values", [])
        if not rows or rows[0] != TABS[tab]:
            raise SheetsError(f"Headers of tab '{tab}' are wrong. Run: python manage.py setup_sheets")
        self.cache[tab] = (time.monotonic(), rows)
        return rows

    def _rows(self, tab, fresh=False):
        """Yields (sheet row number, record). Row numbers are never used as IDs."""
        headers = TABS[tab]
        for number, row in enumerate(self._values(tab, fresh)[1:], start=2):
            if any(row):
                yield number, dict(zip(headers, row + [""] * (len(headers) - len(row))))

    def _check_fields(self, tab, data):
        unknown = set(data) - set(TABS[tab])
        if unknown:
            raise SheetsError(f"Unknown columns for {tab}: {', '.join(sorted(unknown))}")

    def find(self, tab, **filters):
        """find('Leads', **{'Lead Status': 'Open'})"""
        with self.lock:
            self._check_fields(tab, filters)
            return [r for _, r in self._rows(tab)
                    if all(r[k] == str(v) for k, v in filters.items())]

    def insert(self, tab, data, unique=()):
        with self.lock:
            self._check_fields(tab, data)
            for column in unique:
                value = str(data.get(column, "")).strip().lower()
                if value and any(r[column].strip().lower() == value
                                 for _, r in self._rows(tab, fresh=True)):
                    raise DuplicateRecord(f"{column} already exists in {tab}")
            headers = TABS[tab]
            stamp = now()
            record = {h: "" for h in headers}
            record.update({k: "" if v is None else str(v) for k, v in data.items()})
            record[headers[0]] = f"{ID_PREFIX[tab]}-{uuid.uuid4().hex[:12].upper()}"
            for column in ("Created At", "Updated At"):
                if column in headers:
                    record[column] = stamp
            # RAW: customer text is never run as a formula.
            # No automatic retry: a repeated append could create a duplicate row.
            self._run(self.api.values().append(
                spreadsheetId=self.sheet_id, range=tab, valueInputOption="RAW",
                insertDataOption="INSERT_ROWS",
                body={"values": [[record[h] for h in headers]]}), retries=0)
            self.cache.pop(tab, None)
            return record

    def update(self, tab, record_id, changes, expected_updated_at=None):
        with self.lock:
            self._check_fields(tab, changes)
            headers = TABS[tab]
            id_column = headers[0]
            if {id_column, "Created At"} & set(changes):
                raise SheetsError("ID and Created At cannot be changed")
            for number, record in self._rows(tab, fresh=True):
                if record[id_column] != record_id:
                    continue
                if expected_updated_at and record.get("Updated At") != expected_updated_at:
                    raise EditConflict("Someone else changed this record. Reload and try again.")
                record.update({k: "" if v is None else str(v) for k, v in changes.items()})
                if "Updated At" in headers:
                    record["Updated At"] = now()
                self._run(self.api.values().update(
                    spreadsheetId=self.sheet_id, range=f"{tab}!A{number}",
                    valueInputOption="RAW", body={"values": [[record[h] for h in headers]]}))
                self.cache.pop(tab, None)
                return record
            raise RecordNotFound(f"{record_id} not found in {tab}")

    def setup(self):
        """Creates missing tabs and headers. Never overwrites existing data."""
        with self.lock:
            info = self._run(self.api.get(spreadsheetId=self.sheet_id))
            existing = {s["properties"]["title"] for s in info["sheets"]}
            missing = [t for t in TABS if t not in existing]
            if missing:
                self._run(self.api.batchUpdate(
                    spreadsheetId=self.sheet_id,
                    body={"requests": [{"addSheet": {"properties": {"title": t}}} for t in missing]}),
                    retries=0)
            report = []
            for tab, headers in TABS.items():
                rows = self._run(self.api.values().get(
                    spreadsheetId=self.sheet_id, range=tab)).get("values", [])
                if not rows:
                    self._run(self.api.values().update(
                        spreadsheetId=self.sheet_id, range=f"{tab}!A1",
                        valueInputOption="RAW", body={"values": [headers]}))
                    report.append(f"{tab}: headers added")
                elif rows[0] == headers:
                    report.append(f"{tab}: OK")
                elif (tab == "Users" and rows[0] == TABS["Conversations"]
                      and all(not any(str(cell).strip() for cell in row[12:]) for row in rows[1:])):
                    # A prior setup version wrote the Conversations header into Users!A1.
                    # Recover only this exact signature, and only when M:N contain no user data.
                    self._run(self.api.values().update(
                        spreadsheetId=self.sheet_id, range="Users!A1",
                        valueInputOption="RAW", body={"values": [headers]}))
                    self._run(self.api.values().update(
                        spreadsheetId=self.sheet_id, range="Users!M1:N1",
                        valueInputOption="RAW", body={"values": [["", ""]]}))
                    report.append("Users: displaced Conversations header repaired; user rows preserved")
                elif (tab in {"Users", "Conversations"} and rows[0]
                      and len(rows[0]) <= len(headers)
                      and [_header_key(h) if tab == "Users" else h for h in rows[0]] == headers[:len(rows[0])]
                      and len(set(_header_key(h) for h in rows[0])) == len(rows[0])):
                    # Only rewrite the header row; user and CRM data rows are never touched.
                    self._run(self.api.values().update(
                        spreadsheetId=self.sheet_id, range=f"{tab}!A1",
                        valueInputOption="RAW", body={"values": [headers]}))
                    report.append(f"{tab}: compatible headers normalized/appended")
                elif tab == "Users" and rows[0] == TABS["Conversations"]:
                    report.append("Users: unsafe recovery blocked; data exists beyond column L")
                else:
                    report.append(f"{tab}: DIFFERENT headers, not changed. Please check.")
            self.cache.clear()
            return report
