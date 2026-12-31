import os
import json
import logging
from pathlib import Path

from django.conf import settings
from google.oauth2 import service_account
from googleapiclient.discovery import build

from .repository import SheetRepository, SheetsError

SCOPES = ["https://www.googleapis.com/auth/spreadsheets"]
_repository = None
logger = logging.getLogger(__name__)


def get_repository():
    """One shared repository, so the cache and lock are shared too."""
    global _repository
    if _repository is None:
        sheet_id = os.getenv("GOOGLE_SHEET_ID")
        if not sheet_id:
            raise SheetsError("Google Sheets is not configured. Set GOOGLE_SHEET_ID.")
        try:
            service_json = os.getenv("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip()
            if service_json:
                credentials = service_account.Credentials.from_service_account_info(
                    json.loads(service_json), scopes=SCOPES
                )
            else:
                key_file = os.getenv("GOOGLE_SERVICE_ACCOUNT_FILE", "").strip()
                if not key_file:
                    raise ValueError("Google service-account configuration is missing.")
                path = Path(key_file)
                if not path.is_absolute():
                    path = Path(settings.BASE_DIR) / path
                if not path.is_file():
                    raise FileNotFoundError("Google service-account file is missing.")
                credentials = service_account.Credentials.from_service_account_file(
                    str(path), scopes=SCOPES
                )
            service = build("sheets", "v4", credentials=credentials, cache_discovery=False)
            _repository = SheetRepository(service, sheet_id)
        except Exception as error:
            # Never log exception text here: credential parsing errors may echo input.
            logger.error("Google Sheets client initialization failed; error_type=%s.", type(error).__name__)
            raise SheetsError(
                "Google Sheets service-account configuration is missing or invalid. Contact the administrator."
            ) from error
    return _repository
