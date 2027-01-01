# OPDSlot

Multi-tenant clinic booking and live OPD queue. Node.js, Express 5, MongoDB 8 with Mongoose 9, React (Vite, Tailwind), Docker Compose.

## Architecture

```mermaid
flowchart LR
  B[React app] -->|REST with HttpOnly cookie| V[Vite proxy]
  V --> A[Express API]
  A -->|SSE queue-changed| B
  R[Razorpay or mock] -->|signed webhook| A
  A -->|orders and refunds| R
  A --> M[(MongoDB)]
```

## Engineering highlights
- **Tenant isolation:** `clinicId` comes only from the signed-in user. Other clinics’ records return 404.
- **Slot locking:** a partial unique index allows one active booking per slot. Holds last 10 minutes, at most 2 per patient. Hours and queue days use the clinic timezone.
- **Payments:** signature check on the raw body, event deduplication, conditional state changes and idempotent refunds. A cancelled or expired booking is never revived.
- **Live queue:** SSE says when to refetch, so reconnects recover from the database. ETA uses a rolling average plus announced delay.

## Public directory
No login needed, read-only:
- `GET /api/public/clinics`
- `GET /api/public/clinics/:slug/doctors`

Free slots and booking need a patient signed in to that clinic. One email belongs to one clinic.

Doctor portraits go in `frontend/public/doctors/` (see the note there).

## Verification
| Command | Checks |
|---|---|
| `verify:tenant` | 42/42 |
| `verify:slot` | 24/24 |
| `verify:payment` | 31/31 |
| `verify:queue` | 36/36 |
| **Total** | **132/132** |

## Quick start
```bash
docker compose up --build -d --wait
docker compose exec backend npm run verify:tenant   # also verify:slot, verify:payment, verify:queue
```
Open http://localhost:5173. The seed creates three clinics (`sunrise`, `lakeview`, `apex-care`). Demo buttons sign in to the Sunrise clinic. Or use `owner@`, `reception@`, `doctor@` or `patient@` followed by `sunrise.demo`, password `Demo@12345`. Patient sign-up uses clinic code `sunrise`, `lakeview` or `apex-care`. These are local demo credentials, not for deployment.

Razorpay Test Mode: set `PAYMENTS_MODE=razorpay` and the three keys in `.env`, enable auto-capture, and send `payment.captured`, `refund.processed` and `refund.failed` through a tunnel to `/api/payments/webhook`.

## Honest scope and trade-offs
- The SSE connection map and the walk-in, check-in and staff-deactivation locks are in memory. More than one replica needs shared pub/sub (for example Redis) and distributed locks.
- Verified with `PAYMENTS_MODE=mock` only. Live Razorpay Test Mode has not been run with real keys.
- Fixed 09:00–17:00 IST hours, with no recurring schedule templates.
- Cash stays in `dueDesk` (there is no “Mark cash received”), and unpaid walk-ins are included.
- A wrong amount or currency logs `payment.amount_mismatch` and needs a manual refund. A failed cancel-time refund stays `refund_pending` until the desk clicks “Retry refund”.
- Deactivation closes open streams at once. An expired JWT takes effect on reconnect.
- The queue shows at most 50 doctors and 200 bookings per doctor, without pagination. Average wait covers scheduled bookings only.
- Audit entries are written after each change, not in the same transaction.

## Screenshots
`screenshots/` and the CI run will be refreshed after a visual check of the new UI.
To be added: login and sign-up, patient ETA, reception board, doctor view, owner overview, audit log.
<!-- After adding the files: ![Reception queue](screenshots/reception-queue.png) -->
