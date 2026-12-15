# Pinvale

A paper-inspired calendar, weekly planner, sticky-note pinboard and focus timer.

## Architecture

- `apps/web`: React + TypeScript + Vite + Tailwind client.
- `apps/api`: Express + TypeScript API, Prisma ORM and PostgreSQL.
- Authentication: bcrypt password hashing and short-lived JWT bearer tokens.
- Data isolation: every user-owned query is scoped to the authenticated user.

## Requirements

- Node.js 20+
- PostgreSQL 15+

## Local setup

1. Copy `apps/api/.env.example` to `apps/api/.env` and set `DATABASE_URL` and a long random `JWT_SECRET`.
2. From the repository root run `npm install`.
3. Run `npm run db:generate`.
4. Run `npm run db:migrate`.
5. Run `npm run dev`.
6. Open the Vite URL (normally `http://localhost:5173`). API health: `http://localhost:4000/api/health`.

The web app expects `VITE_API_URL` to point to the API origin. It defaults to `http://localhost:4000`.

## Production deployment

### API on Render

- Create a PostgreSQL database and a Node web service from this repository.
- Root directory: repository root.
- Build command: `npm install && npm run db:generate && npm run build`.
- Start command: `npm --workspace apps/api run start`.
- Set `DATABASE_URL` to the Render internal database URL, `JWT_SECRET` to a cryptographically random secret, `CLIENT_ORIGIN` to the deployed web origin, and `NODE_ENV=production`.
- Run migrations as a release/pre-deploy command: `npm run db:migrate`.

### Web on Vercel

- Root directory: repository root.
- Build command: `npm install && npm --workspace apps/web run build`.
- Output directory: `apps/web/dist`.
- Set `VITE_API_URL` to the public Render API URL.

For a monorepo deployment, ensure the build system installs workspace dependencies from the repository root. Configure HTTPS on both services.

## Security and operations

- Passwords are hashed with bcrypt; JWT secrets must never be committed.
- API endpoints use schema validation, CORS allowlisting, Helmet headers, JSON size limits and rate limiting.
- Database queries are parameterized through Prisma; user-owned records are scoped by user ID.
- Add a managed error-monitoring provider and run load tests before public launch. Configure database backups and alerting at the hosting provider.

## Current product scope

Authentication, tasks, notes, projects, focus sessions, dashboard metrics, monthly calendar, weekly agenda, pinboard, and focus timer are implemented as working application flows. Email/SMS reminders are not enabled until a delivery provider is configured; the current release stores due dates and surfaces them in the calendar and planner.

## Validation status

This archive contains the application source and initial PostgreSQL migration. Dependency installation and a full production build could not be completed in the authoring environment, so run the setup and build commands above before deployment. Configure production monitoring, backups, connection pooling, and a load test against the selected hosting plan before opening registration publicly.

## API smoke test

With the API running and database migrated, run `npm run test:smoke` from the repository root. It creates a uniquely named test account, verifies task and note operations, then removes the test records. The test account remains and can be deleted from PostgreSQL after the run.
