#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/backend"
[ -d .venv ] || python3 -m venv .venv
. .venv/bin/activate
pip install -q -r requirements.txt
python manage.py makemigrations pos
python manage.py migrate
python manage.py seed_demo
python manage.py runserver &
trap "kill $!" EXIT
cd ../frontend
npm install
npm run dev
