# Modern POS (core release)
Needs Python 3.10+ and Node 18+.

## Run
- Mac/Linux: `./start-dev.sh`
- Windows PowerShell: `powershell -ExecutionPolicy Bypass -File .\start-dev.ps1`

Open http://localhost:5173. Demo logins (password `demo1234`): `owner`, `manager`, `cashier`.

## Offline use
The app shell is cached only in a built app: with the backend running, `cd frontend && npm run build && npm run preview`, sign in once, then go offline.
Phones need HTTPS for camera scanning, installation and offline mode.

## Included
Separate data per business, JWT login, cost hidden from cashiers, USB and camera scanning, checkout, stock deduction, offline sale queue, print/PDF and WhatsApp receipts.

## Not included
Business sign-up screen, settings and product editing, staff management, PIN switching, split/multi-currency/credit payments, wholesale, discounts, parked sales, refunds, stock receiving, CSV, shifts, expenses, reports, audit log, Bluetooth printing.

## Deploy
Set `DEBUG=0`, `SECRET_KEY`, `ALLOWED_HOSTS` and `DB_NAME/USER/PASSWORD/HOST/PORT` (PostgreSQL). Install gunicorn, run `python manage.py makemigrations pos`, `python manage.py migrate`, then `gunicorn config.wsgi`.
Serve `frontend/dist` over HTTPS and proxy `/api` to gunicorn. Do not run `seed_demo` in production.
Devices with unsynced sales keep them in the browser, so do not clear site data.
