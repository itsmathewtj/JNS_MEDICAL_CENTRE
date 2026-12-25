# Static frontend mode

The public website can be served without the external backend. No frontend API request is sent while static mode is enabled.

## Disconnected integrations

- Public reviews: `GET /api/reviews`, `POST /api/reviews`, and `/api/reviews/stream` are disabled. The review form keeps its frontend validation and reports that submissions are not sent or saved.
- Public enquiries: `POST /api/enquiries` is disabled for the contact popup, Contact page form, and homepage enquiry form. Existing frontend validation remains active; valid submissions are reported as unavailable and are not saved.
- Admin: login, session validation, logout, dashboard data, reviews, enquiries, records, notifications, and other protected requests are disabled. The existing login and dashboard files remain in place; no alternate or mock authentication is provided.

## Reconnection points

- `PUBLIC_API_ENABLED` in `js/main.js` controls public review and enquiry requests.
- `ADMIN_API_ENABLED` in `admin/js/api.js` controls admin requests and authentication.

Both are currently `false`. The API clients and backend files are preserved for later integration. The existing `vercel.json` proxy rewrite is retained and is not called by the static frontend.

## Local preview

Run `npm run dev` from the project root and open `http://localhost:3000/`. Do not open pages with a `file://` URL.
