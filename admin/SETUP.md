# Admin panel deployment

## Runtime and data

The public website is static HTML, CSS, and browser JavaScript. The admin API is implemented as Vercel Node functions in `api/`, with Neon PostgreSQL as its data store. Install Node.js 20 or newer, run `npm install`, and install the Vercel CLI with `npm install --global vercel` before local development. Start the site from the project root with `npm run dev`, then open `http://localhost:3000/admin/login.html`. Do not open the HTML file directly with a `file://` URL; that prevents the browser from reaching the API routes.

## Database

1. Create a Neon PostgreSQL database.
2. Run `database/schema.sql` in the Neon SQL editor once. It creates review, submission, audit, session, and rate-limit tables and indexes.
3. For isolated local testing, use a dedicated local/test database only. Set `DATABASE_URL` (or `POSTGRES_URL`) to that test database. Do not point local development at production.

## Admin secrets

Set these only in local `.env` (which is gitignored) and Vercel environment settings. Never add values to source control:

- `ADMIN_EMAIL`: authorized staff sign-in email.
- `ADMIN_PASSWORD_HASH`: bcrypt hash, not the password itself.
- `SESSION_SECRET`: long random secret used to hash opaque session tokens.
- `DATABASE_URL`: Neon connection string.

Create a bcrypt hash interactively after installing dependencies with `node admin/create-password-hash.js`. Enter a unique password of at least 12 characters; copy the printed hash directly into `ADMIN_PASSWORD_HASH`. Generate a session secret with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`. Do not reuse a database password as a session secret. The earlier short initial password should be replaced with a unique, long password before deployment.

Set `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, and `SESSION_SECRET` in local `.env` for local testing. `DATABASE_URL` or `POSTGRES_URL` must point to the test database. Never use production credentials for local checks. The staff admin email is not included in the repository.

## Routes

- `/admin/login.html` — sign-in page.
- `/admin/dashboard.html` — protected dashboard; middleware and `/api/admin/auth/me` check the active session.
- `/api/admin/auth/login`, `/api/admin/auth/me`, `/api/admin/auth/logout` — cookie session endpoints.
- `/api/admin/dashboard/stats`, `/api/admin/reviews`, `/api/admin/submissions` — supported authenticated reads and limited review/submission management.
- `/api/ingest` — validated public ingestion for the existing enquiry and review forms.

The existing real forms found in the repository are the homepage appointment enquiry, Contact page enquiry, and homepage review form. There is no standalone appointment form or home-care form; home-care requests are not fabricated. Reviews currently collect name, rating, and message only, so review email is blank unless the form is later changed.

## Verification checklist

- Use an isolated disposable test database, then apply `database/schema.sql` only after separately reviewing and authorizing that action.
- Sign in with the provisioned account; check `/api/admin/auth/me` returns 200 while signed in and 401 after sign out.
- Open `/admin/dashboard.html` directly without a session and confirm it redirects to login.
- Submit each existing enquiry form and a review; confirm the rows and activity events appear in Neon and the admin tables.
- Test invalid input, search/date filters, status and note updates, deletes, pagination, and CSV export.
- Check the login and dashboard at desktop and mobile widths.
- Confirm `.env` remains ignored with `git check-ignore .env` and no secrets are present in the Git diff.
