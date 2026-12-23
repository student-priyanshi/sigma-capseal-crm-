import os
from pathlib import Path

from django.conf import settings
from google.oauth2 import service_account
from googleapiclient.discovery import build

from .repository import SheetRepository, SheetsError

SCOPES = ["https://www.googleapis.com/auth/spreadsheets"]
_repository = None


def get_repository():
    """One shared repository, so the cache and lock are shared too."""
    global _repository
    if _repository is None:
        sheet_id = os.getenv("GOOGLE_SHEET_ID")
        key_file = os.getenv("GOOGLE_SERVICE_ACCOUNT_FILE")
        if not sheet_id or not key_file:
            raise SheetsError("Set GOOGLE_SHEET_ID and GOOGLE_SERVICE_ACCOUNT_FILE in backend/.env")
        path = Path(settings.BASE_DIR) / key_file  # an absolute path also works
        if not path.is_file():
            raise SheetsError(f"Service account file not found: {path}")
        credentials = service_account.Credentials.from_service_account_file(str(path), scopes=SCOPES)
        service = build("sheets", "v4", credentials=credentials, cache_discovery=False)
        _repository = SheetRepository(service, sheet_id)
    return _repository
