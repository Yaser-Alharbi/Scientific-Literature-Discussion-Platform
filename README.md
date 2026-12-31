## What It Is

A web app that lets researchers search for academic papers, save key extracts, and discuss them over live video/audio streams — combining paper discovery, a personal extract library, and real-time discussion rooms in one place.

## Key Features

- **Live discussion rooms** with real-time video, audio, and text chat powered by LiveKit WebRTC
- **Role-based room control** — hosts can promote viewers to guest speakers or demote them mid-session
- **Academic paper search** through OpenAlex, with DOIs and open-access PDF links
- **Paper extract library** — save passages from papers with metadata and share them as references during live discussions
- **Dual authentication** — sign in with email/password or Google OAuth, synced across Firebase and Django
- **Research interest filtering** — tag your profile and rooms with research interests to find relevant discussions

## Tech Stack

**Frontend:** Next.js 14, React 18, TypeScript, Tailwind CSS, Zustand, Firebase Auth, LiveKit Components

**Backend:** Django 5.1, Django REST Framework, Firebase Admin SDK, LiveKit Server SDK, PostgreSQL, Gunicorn

## Architecture

The Next.js frontend talks to a Django REST API. In development, Next.js proxies all `/api/*` requests to Django to avoid CORS configuration. Authentication works in two layers: Firebase handles sign-in and token issuance on the client, and Django verifies those tokens server-side using a custom authentication class that maps each Firebase user to a Django User record. For live rooms, Django generates LiveKit access tokens and the frontend connects directly to LiveKit Cloud for video/audio transport. Paper searches go through the backend to OpenAlex, which returns DOIs and open-access PDF links with each paper. The backend caches each search for 24 hours.

## How to Run It

### Prerequisites

Python 3.11+, Node.js 22.15+, a Firebase project (Email/Password + Google auth enabled), a LiveKit Cloud account, and a free OpenAlex API key.

### Backend

```bash
cd backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
```

### Frontend

```bash
cd frontend
npm install
```

### Start

From the main folder, with the Python environment active:

```bash
npm run dev
```

This starts the backend on port 8000 and the frontend on `http://localhost:3000`. Ctrl+C stops both.

See `.env.example` for required environment variables.

To try the app without creating accounts, use the test users described in `docs/testing.md`.
