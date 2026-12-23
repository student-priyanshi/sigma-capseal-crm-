import os
import tempfile
from pathlib import Path
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.test import SimpleTestCase

from integrations.secure_store import EncryptedTokenStore, SecureStoreError


class EncryptedTokenStoreTest(SimpleTestCase):
    def test_credentials_are_encrypted_and_state_is_single_use(self):
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {
            "OAUTH_TOKEN_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
            "OAUTH_TOKEN_STORE_FILE": str(Path(directory) / "tokens.enc"),
        }):
            store = EncryptedTokenStore()
            store.put("USR-1", "gmail", {"refresh_token": "sentinel-refresh-value"})
            encrypted = (Path(directory) / "tokens.enc").read_text()
            self.assertNotIn("sentinel-refresh-value", encrypted)
            self.assertEqual(store.get("USR-1", "gmail")["refresh_token"], "sentinel-refresh-value")

            store.save_state("USR-1", "gmail", "nonce-1")
            self.assertTrue(store.consume_state("USR-1", "gmail", "nonce-1"))
            self.assertFalse(store.consume_state("USR-1", "gmail", "nonce-1"))

    def test_missing_encryption_key_fails_closed(self):
        with patch.dict(os.environ, {"OAUTH_TOKEN_ENCRYPTION_KEY": ""}):
            with self.assertRaises(SecureStoreError):
                EncryptedTokenStore().get("USR-1", "gmail")
