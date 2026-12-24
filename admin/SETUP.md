# Admin panel setup

## Local frontend preview

The website and Admin Panel frontend use static HTML, CSS, and browser JavaScript. For a local preview, use Node.js 20 or newer, run `npm install`, install the Vercel CLI with `npm install --global vercel`, then run `npm run dev` from the project root. Open `http://localhost:3000/admin/login.html`. Do not open the HTML file directly with a `file://` URL because the browser then cannot use the configured API service normally.

The Vercel CLI is used here to serve the frontend locally. The admin API is hosted externally on Back4App; this project guide does not configure or deploy that backend.

## Admin authentication API

The frontend uses the existing externally hosted Back4App API and Bearer JWT authentication. It does not use cookie authentication.

- `POST /admin-api/login` accepts `{ "email": "...", "password": "..." }` and returns `{ "token": "<jwt>", "email": "..." }` on success.
- The frontend stores the returned JWT in `sessionStorage`; it does not store the password.
- `GET /admin-api/me` validates the current token. A valid response includes `authenticated`, `email`, and `expiresAt`.
- Protected requests send `Content-Type: application/json` and `Authorization: Bearer <token>` with `credentials: 'omit'`.
- `POST /admin-api/logout` sends the Bearer token. The frontend then clears its stored authentication state and returns to the login page.
- A `401` means the token is missing, expired, or revoked. The frontend clears the token and redirects to login.

The backend developer handles Back4App deployment and CORS configuration. The backend `CORS_ORIGIN` setting must contain the exact frontend origin, without a trailing slash. The frontend does not configure backend CORS.

## Local verification

- Start the local frontend preview with `npm run dev` and open `/admin/login.html` through the local server.
- After sign-in, confirm the dashboard loads and the browser calls `GET /admin-api/me` with the Bearer header.
- Sign out and confirm the frontend returns to the login page. A revoked or expired token should also cause a `401` and redirect.
- In the browser Network panel, confirm protected requests include the Bearer header and use `credentials: 'omit'`.
- Backend deployment, CORS preflight checks, and any live API verification are handled by the backend developer.
