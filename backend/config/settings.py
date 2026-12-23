import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
DEBUG = os.getenv("DEBUG", "False") == "True"
ALLOWED_HOSTS = os.getenv("ALLOWED_HOSTS", "localhost,127.0.0.1").split(",")

INSTALLED_APPS = ["corsheaders", "rest_framework", "integrations.google_sheets"]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# No database: CRM data will live in Google Sheets.
DATABASES = {}

CORS_ALLOWED_ORIGINS = os.getenv(
    "CORS_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
).split(",")

REST_FRAMEWORK = {
    # Every API needs a Firebase login unless it says AllowAny.
    "DEFAULT_AUTHENTICATION_CLASSES": ["authentication.auth.FirebaseAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "EXCEPTION_HANDLER": "config.errors.handle",
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
}

# Send Gmail integration diagnostics to the same terminal as runserver. The views log
# exception classes and provider status only; OAuth tokens and request payloads are excluded.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "gmail_console": {
            "format": "%(asctime)s %(levelname)s %(name)s: %(message)s",
        },
    },
    "handlers": {
        "gmail_console": {
            "class": "logging.StreamHandler",
            "formatter": "gmail_console",
        },
    },
    "loggers": {
        "integrations.gmail": {
            "handlers": ["gmail_console"],
            "level": "INFO",
            "propagate": False,
        },
    },
}
USE_TZ = True
TIME_ZONE = "Asia/Kolkata"
