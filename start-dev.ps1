$ErrorActionPreference = "Stop"
Set-Location "$PSScriptRoot\backend"
if (-not (Test-Path .venv)) { python -m venv .venv }
.\.venv\Scripts\python -m pip install -q -r requirements.txt
.\.venv\Scripts\python manage.py makemigrations pos
.\.venv\Scripts\python manage.py migrate
.\.venv\Scripts\python manage.py seed_demo
Start-Process .\.venv\Scripts\python -ArgumentList "manage.py","runserver"
Set-Location ..\frontend
npm install
npm run dev
