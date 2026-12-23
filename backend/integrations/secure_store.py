"""Encrypted backend-only storage for per-user third-party OAuth credentials."""

import json
import os
import tempfile
import threading
import time
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings


class SecureStoreError(RuntimeError):
    pass


_lock = threading.RLock()


def _store_path():
    configured = os.getenv("OAUTH_TOKEN_STORE_FILE", ".private/provider-tokens.enc")
    path = Path(configured)
    return path if path.is_absolute() else Path(settings.BASE_DIR) / path


def _cipher():
    key = os.getenv("OAUTH_TOKEN_ENCRYPTION_KEY", "").strip()
    if not key:
        raise SecureStoreError("OAUTH_TOKEN_ENCRYPTION_KEY is not configured.")
    try:
        return Fernet(key.encode("ascii"))
    except (ValueError, UnicodeEncodeError) as error:
        raise SecureStoreError("OAUTH_TOKEN_ENCRYPTION_KEY is invalid.") from error


class EncryptedTokenStore:
    """Atomic encrypted JSON vault keyed by CRM user ID; never writes secrets to Sheets."""

    @staticmethod
    def _load(cipher):
        path = _store_path()
        if not path.exists():
            return {"credentials": {}, "states": {}}
        try:
            data = cipher.decrypt(path.read_bytes())
            loaded = json.loads(data.decode("utf-8"))
        except (OSError, InvalidToken, UnicodeDecodeError, json.JSONDecodeError) as error:
            raise SecureStoreError("The encrypted OAuth token store could not be read.") from error
        if not isinstance(loaded, dict):
            raise SecureStoreError("The encrypted OAuth token store has an invalid format.")
        loaded.setdefault("credentials", {})
        loaded.setdefault("states", {})
        return loaded

    @staticmethod
    def _save(cipher, data):
        path = _store_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(path.parent, 0o700)
        except OSError:
            pass
        encrypted = cipher.encrypt(json.dumps(data, separators=(",", ":")).encode("utf-8"))
        tmp_name = None
        try:
            with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".oauth-", delete=False) as tmp:
                tmp_name = tmp.name
                try:
                    os.chmod(tmp_name, 0o600)
                except OSError:
                    pass
                tmp.write(encrypted)
                tmp.flush()
                os.fsync(tmp.fileno())
            os.replace(tmp_name, path)
            try:
                os.chmod(path, 0o600)
            except OSError:
                pass
        except OSError as error:
            if tmp_name:
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass
            raise SecureStoreError("The encrypted OAuth token store could not be saved.") from error

    def get(self, user_id, provider):
        cipher = _cipher()
        with _lock:
            return self._load(cipher)["credentials"].get(str(user_id), {}).get(provider)

    def put(self, user_id, provider, value):
        cipher = _cipher()
        with _lock:
            data = self._load(cipher)
            data["credentials"].setdefault(str(user_id), {})[provider] = value
            self._save(cipher, data)

    def delete(self, user_id, provider):
        cipher = _cipher()
        with _lock:
            data = self._load(cipher)
            providers = data["credentials"].get(str(user_id), {})
            providers.pop(provider, None)
            if not providers:
                data["credentials"].pop(str(user_id), None)
            self._save(cipher, data)

    def has(self, user_id, provider):
        return self.get(user_id, provider) is not None

    def save_state(self, user_id, provider, nonce, ttl_seconds=600):
        cipher = _cipher()
        with _lock:
            data = self._load(cipher)
            data["states"].setdefault(str(user_id), {})[provider] = {
                "nonce": nonce,
                "expires_at": int(time.time()) + ttl_seconds,
            }
            self._save(cipher, data)

    def consume_state(self, user_id, provider, nonce):
        cipher = _cipher()
        with _lock:
            data = self._load(cipher)
            providers = data["states"].get(str(user_id), {})
            saved = providers.pop(provider, None)
            if not providers:
                data["states"].pop(str(user_id), None)
            self._save(cipher, data)
        return bool(saved and saved.get("expires_at", 0) >= time.time()
                    and saved.get("nonce") == nonce)


token_store = EncryptedTokenStore()


def _gmail_user_row(user_id):
    # Imported lazily to avoid coupling the OAuth state vault to Sheets initialization.
    from integrations.google_sheets import client
    rows = client.get_repository().find("Users", **{"User ID": str(user_id)})
    if len(rows) != 1:
        raise SecureStoreError("The CRM user row for Gmail credentials was not found uniquely.")
    return rows[0]


def get_gmail_credentials(user_id):
    raw = _gmail_user_row(user_id).get("Gmail OAuth Credentials", "")
    if not raw:
        return None
    try:
        return json.loads(_cipher().decrypt(raw.encode("ascii")).decode("utf-8"))
    except (InvalidToken, UnicodeEncodeError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise SecureStoreError("Encrypted Gmail credentials could not be decrypted.") from error


def put_gmail_credentials(user_id, credentials):
    from integrations.google_sheets import client
    encrypted = _cipher().encrypt(json.dumps(credentials, separators=(",", ":")).encode("utf-8")).decode("ascii")
    client.get_repository().update("Users", str(user_id), {"Gmail OAuth Credentials": encrypted})


def delete_gmail_credentials(user_id):
    from integrations.google_sheets import client
    client.get_repository().update("Users", str(user_id), {"Gmail OAuth Credentials": ""})
