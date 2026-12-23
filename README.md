# Sigma CapSeal CRM - Phase 1 (setup)

## Pehle install karo (ek hi baar)
1. Python 3.12 ya naya: https://python.org (install karte waqt "Add Python to PATH" tick karo)
2. Node.js LTS: https://nodejs.org
3. Check (Windows CMD): `python --version` aur `node --version`

## Backend (CMD window 1)
Zip extract karo, `sigma-crm` folder kholo, address bar mein `cmd` likh kar Enter dabao.

    cd backend
    python -m venv venv
    venv\Scripts\activate
    pip install -r requirements.txt
    copy .env.example .env
    python manage.py test tests
    daphne -b 127.0.0.1 -p 8000 config.asgi:application

Test mein `OK` dikhna chahiye. Phir browser mein http://127.0.0.1:8000/api/health/ kholo.

## Frontend (nayi CMD window 2, sigma-crm folder se)

    cd frontend
    npm install
    copy .env.example .env
    npm run dev

http://localhost:5173 kholo. "Backend is connected." dikhna chahiye.
Band karne ke liye dono windows mein Ctrl + C.

## .env variables
- DJANGO_SECRET_KEY: Django ka secret. Koi bhi lamba random text likho.
- DEBUG: True sirf apne computer par. Render par False.
- ALLOWED_HOSTS: backend kis address par chalega.
- CORS_ALLOWED_ORIGINS: kaunsa frontend backend ko call kar sakta hai.
- VITE_API_URL: frontend ko backend ka address. Isme secret kabhi mat rakho.

## Folders
- backend/config: settings aur URLs
- backend/authentication, users, leads, conversations, followups, dashboards: CRM ke modules
- backend/integrations: Google Sheets, Gmail, WhatsApp
- backend/ai_agents: har AI skill ka alag folder
- backend/tests: tests
- frontend/src: React code

Module folders abhi khaali hain. Unka code aage ke phases mein aayega.

---
# Phase 2: Google Sheets

1. Google Cloud mein Google Sheets API enable karo aur service account ki JSON key banao.
2. Us file ka naam `service-account.json` rakho aur `backend` folder mein daalo.
3. JSON ke andar ki `client_email` ko apni Sheet mein Share > Editor do.
4. `backend/.env` mein ye do lines jodo:

       GOOGLE_SHEET_ID=sheet URL mein /d/ aur /edit ke beech wala hissa
       GOOGLE_SERVICE_ACCOUNT_FILE=service-account.json

5. CMD (backend folder):

       venv\Scripts\activate
       pip install -r requirements.txt
       python manage.py test tests
       python manage.py setup_sheets
       python manage.py test_sheets

Dhyan do: Sheet ki header row khud mat badlo. JSON file kabhi share ya GitHub par upload mat karo.
Render par ek hi worker chalana, kyunki lock sirf ek process mein kaam karta hai.

---
# Phase 3: Firebase login aur permissions

## Firebase setup
1. https://console.firebase.google.com > Add project.
2. Build > Authentication > Get started > Sign-in method > Email/Password > Enable > Save.
3. Project settings (gear) > General > Your apps > Web (</>) > Register app.
   Config ke 4 values `frontend/.env` mein daalo:
   VITE_FIREBASE_API_KEY (apiKey), VITE_FIREBASE_AUTH_DOMAIN (authDomain),
   VITE_FIREBASE_PROJECT_ID (projectId), VITE_FIREBASE_APP_ID (appId)
4. Project settings > Service accounts > Generate new private key.
   File ka naam `firebase-key.json` rakho aur `backend` mein daalo. Ye SECRET hai.
5. `backend/.env` mein jodo:

       FIREBASE_SERVICE_ACCOUNT_FILE=firebase-key.json
       ADMIN_EMAIL=aapki-email

## Run
    cd backend
    venv\Scripts\activate
    pip install -r requirements.txt
    python manage.py test tests
    python manage.py runserver

Nayi window:

    cd frontend
    npm install
    npm run dev

## Pehla login
ADMIN_EMAIL se "Create account" dabao, inbox (ya spam) mein verification link kholo, phir Log in.
Admin salesperson ka naam aur email add kare. Salesperson usi email se "Create account" kare.

## Permission rules
Role hamesha Users tab se aata hai. Salesperson ko sirf wahi leads milti hain jinke
"Assigned Salesperson" mein uska User ID hai.

---
# Salesperson profiles, Gmail and WhatsApp

## Google Sheets profile fields

The existing Users sheet identity headers remain `User ID`, `Name`, and `Email`; these are the existing equivalents of `user_id`, `name`, and `login_email`. The application adds only `Contact Email`, `Contact Number`, `Gmail Connected`, and `WhatsApp Connected`. It appends missing headers and does not replace existing user rows. After deploying this change, run once from `backend`:

    python manage.py setup_sheets

Salespeople can edit their own contact email and number in **My Profile**. The Admin Sales Team page can view those contact fields. The login email, Firebase UID, role, and User ID are not editable from a profile.

## Encrypted provider token storage

Gmail access/refresh credentials are encrypted with Fernet before storage in each salesperson's `Gmail OAuth Credentials` cell in the existing Users sheet. The key stays in backend `backend/.env` (or a production secret manager); it is not stored in Google Sheets. WhatsApp credentials and short-lived OAuth state remain in the encrypted backend file. Generate a Fernet key locally and set it as `OAUTH_TOKEN_ENCRYPTION_KEY`:

    python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

Keep `OAUTH_TOKEN_STORE_FILE` on persistent, access-controlled storage in deployments so OAuth state and WhatsApp connections survive restarts. Back up encrypted provider data and its key separately. The Sheets repository already requires a single backend worker for its in-process lock; use the same single-worker constraint for the local encrypted token store unless shared locking/storage is added.

Copy variable names from `backend/.env.integrations.example` into `backend/.env`. Do not commit that private `.env` file.

## Gmail OAuth and sending

1. In Google Cloud Console, enable the Gmail API and configure the OAuth consent screen.
2. Create an OAuth 2.0 **Web application** client. Add the exact value of `GMAIL_REDIRECT_URI` to its authorized redirect URIs. Local default: `http://127.0.0.1:8000/api/integrations/gmail/callback/`.
3. Put the OAuth client ID and secret in backend-only `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` settings. Set `FRONTEND_URL` to the CRM origin.
4. The CRM requests `openid`, `email`, and only the `gmail.send` scope. Each user authorizes their own Gmail account from My Profile; sending is only enabled after the backend exchanges the one-time code, verifies the account, and stores encrypted credentials.
5. Add test users while the consent screen is in testing. Before public use, complete Google’s OAuth verification requirements for the sensitive Gmail send scope.

After adding `Gmail OAuth Credentials` to the Users tab, run `python manage.py setup_sheets` from `backend`. This only appends the header; existing account rows and permissions remain intact. Gmail credential values written to this column are ciphertext and are decrypted only by the backend.

Google references: [Gmail server-side OAuth](https://developers.google.com/workspace/gmail/api/auth/web-server) and [Gmail scopes and verification](https://developers.google.com/workspace/gmail/api/auth/scopes).

## WhatsApp Business Embedded Signup

1. Meta must approve this business as a WhatsApp Solution Partner or Tech Provider for Embedded Signup. This project cannot verify that status. Meta's current Embedded Signup documentation also requires a valid SSL origin and an `account_update` subscription.
2. Configure the Facebook Login for Business WhatsApp Embedded Signup configuration in Meta. Add the exact production HTTPS frontend domain to allowed domains and valid OAuth redirect URIs. Set `VITE_META_APP_ID`, `VITE_META_CONFIG_ID`, optional `VITE_META_SOLUTION_ID`, and `VITE_META_GRAPH_API_VERSION=v27.0` in `frontend/.env`.
3. Set `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_API_VERSION=v27.0`, `META_WEBHOOK_VERIFY_TOKEN`, and `META_COEXISTENCE_ENABLED=false` in `backend/.env`. Grant and review `business_management`, `whatsapp_business_management`, and `whatsapp_business_messaging` for the actual app/config.
4. Only after Meta confirms Tech Provider eligibility and enables Business App Coexistence for the configuration, set `VITE_META_COEXISTENCE_ENABLED=true` and `META_COEXISTENCE_ENABLED=true`. The server will still require Meta's phone lookup to confirm `is_on_biz_app=true` and `platform_type=CLOUD_API` before reporting a connection. Eligible Business App version and business-account requirements are controlled by Meta.
5. Subscribe the Meta app to `messages` and `account_update`. For Coexistence, also configure `smb_message_echoes` and `smb_app_state_sync`. Set the callback URL to `https://<your-public-api-origin>/api/integrations/whatsapp/webhook/` and enter the same verify token. The callback validates the exact request body with `X-Hub-Signature-256`.

The new WhatsApp Inbox uses authenticated WebSockets at `/ws/whatsapp/`. Run the backend with Daphne (one process/worker for this in-memory delivery implementation):

    cd backend
    pip install -r requirements.txt
    daphne -b 127.0.0.1 -p 8000 config.asgi:application

WhatsApp messages, contacts, and statuses are held only in the active browser session and bounded process memory. Offline webhook message contents are discarded after acknowledgement; no WhatsApp message payloads are written to Sheets or logs. Coexistence history webhooks are ignored. The existing Google Sheets Conversations tab and any rows already in it are left intact, but the WhatsApp integration no longer writes to or reads message history from that tab. Refresh, logout, leaving the page, and **Clear session** remove displayed messages. In-memory WebSocket fan-out requires one backend process; multiple workers/instances need an ephemeral non-persistent pub/sub service.

Text messages use Meta's customer service window. Outside that window, only a submitted and approved template may be sent; template component mapping is not yet exposed in this inbox. Local mocked tests do not establish live Meta eligibility, onboarding, or delivery. Test one eligible pilot number before connecting the remaining users.
