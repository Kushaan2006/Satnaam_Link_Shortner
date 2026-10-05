# LinklyWinkly

LinklyWinkly is a URL shortening service that allows users to create short links, custom links, expiring links, and password-protected links while also tracking analytics for each URL.

---

## Features

- Automatic short URL generation
- Custom short URLs
- Expiring links
- Password-protected links
- User authentication
- Dashboard for managing created links
- Click tracking and analytics
- Redis caching for faster redirects
- Rate limiting for authentication and URL creation

---

## Tech Stack

### Frontend
React, TypeScript, Vite, TailwindCSS, DaisyUI, Recharts

### Backend
Node.js, Express, Prisma, JWT, bcrypt

### Database
PostgreSQL, Redis

---

## Architecture

LinklyWinkly uses Layered Architecture.
The project uses a React frontend connected to an Express backend.

PostgreSQL stores users, URLs, and analytics, while Redis is used for caching URLs, storing refresh sessions, and rate limiting.

<img width="4775" height="3272" alt="Satnaam-linkly-winkly-system-architecture-diagram" src="https://github.com/user-attachments/assets/b0cc4d1f-c229-4630-8b16-a5c829d3377b" />

---

## Authentication

LinklyWinkly uses:

- 15-minute JWT access tokens
- Redis-backed refresh sessions
- 30-day session validity
- HTTP-only refresh token cookies
- Protected dashboard and analytics routes

---

## Link Redirection

When a shortened link is opened, the backend first checks Redis for the URL.

If the URL is not cached, PostgreSQL is queried and the result is stored in Redis temporarily for faster future redirects.

Password-protected and expired links are checked before the original URL is returned.

---

## Analytics

Each successful redirect records a click.

Users can view analytics for their own links, including:

- Total clicks
- Daily clicks
- Active days
- Average clicks
- Best-performing day

---

## Local Setup

Clone the repository:

```bash
git clone https://github.com/Kushaan2006/Satnaam_Link_Shortner.git
```

Install backend dependencies:

```bash
cd backend
npm install
```

Install frontend dependencies:

```bash
cd ../frontend
npm install
```

Set up the required `.env` files for PostgreSQL, Redis, JWT, and the API URL.

Run the backend:

```bash
node src/server.js
```

Run the frontend:

```bash
npm run dev
```

---

Author: Kushaan Vir Singh
