# Frontend ↔ backend integration

The website and admin panel are connected to the JNS backend (Express + Postgres).

## Where the backend URL is set (two places)

- `js/main.js` → `PUBLIC_API_BASE_URL` (public site: reviews, enquiries, live review stream)
- `admin/js/api.js` → `BASE_URL` (admin panel: login, dashboard, CRUD, live updates)

Both point at `https://jns-medicalcenter-server.onrender.com`. `BACKEND_URL` in `.env` records the same value, but the browser does not read it (no build step).
Update both if the URL changes. The backend `CORS_ORIGIN` must list the frontend origin
(`http://localhost:3000` for `npm run dev`, plus the Vercel domain).

`PUBLIC_API_ENABLED` / `ADMIN_API_ENABLED` can be set to `false` to switch back to static mode (no requests sent).

## Endpoints used

Public: `GET/POST /api/reviews`, `GET /api/reviews/stream` (SSE), `POST /api/enquiries`.
Admin (Bearer JWT, `/admin-api`): `login`, `me`, `logout`, `dashboard`, `stats`, `search`, `change-password`,
`enquiries` (list / create / `PATCH :id` status new|read|resolved / delete / `mark-read` / `categories` / `departments`),
`patients` (list / `:id` / create / `PUT :id` / delete), `reviews` (list / delete), `notifications`, and `stream?token=` (SSE live refresh).

Status labels in the UI map to the API: Pending=`new`, Reviewed=`read`, Completed=`resolved`.
