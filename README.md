# OPDSlot

**Multi-tenant outpatient (OPD) slot booking, Razorpay payments, real-time arrival-token queue tracking, and clinic analytics.**

Built with Node.js, Express 5, MongoDB 8 (Mongoose 9), React (Vite, Tailwind CSS), Server-Sent Events (SSE), and Docker Compose.

![Node.js](https://img.shields.io/badge/Node.js-Express%205-339933?logo=node.js&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-8%20%2F%20Mongoose%209-47A248?logo=mongodb&logoColor=white)
![React](https://img.shields.io/badge/React-Vite%20%2B%20Tailwind%20CSS-61DAFB?logo=react&logoColor=111827)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Verification](https://img.shields.io/badge/Verification-133%2F133%20passing-16A34A)
![License](https://img.shields.io/badge/License-MIT-blue)

![OPDSlot Public Directory and Landing Page](screenshots/landing.png)

---

## Contents

- [Why OPDSlot](#why-opdslot)
- [Capabilities by Role](#capabilities-by-role)
- [Architecture](#architecture)
- [Engineering Highlights & Invariants](#engineering-highlights--invariants)
- [Public Directory API](#public-directory-api)
- [Screenshots](#screenshots)
- [Verification Suite](#verification-suite)
- [Quick Start](#quick-start)
- [Razorpay Test Mode Setup](#razorpay-test-mode-setup)
- [Honest Scope & Trade-offs](#honest-scope--trade-offs)
- [License](#license)

---

## Why OPDSlot

Outpatient scheduling breaks down in predictable ways once multiple clinics share one platform: cross-clinic data leaks, double-booked slots under race conditions, payment webhooks arriving out of order or after a hold expires, and waiting-room displays drifting out of sync.

OPDSlot treats those as backend correctness problems first—combining strict tenant scoping, database-enforced slot locking, idempotent webhook processing, and database-backed SSE queue updates behind a multi-hospital patient directory and role-scoped operations console.

---

## Capabilities by Role

| Role | Key Workflows |
| --- | --- |
| **Public Visitor** | Read-only hospital directory (`3` seeded clinics, `20` specialists), specialty filtering, and doctor profiles without logging in. |
| **Patient** | Clinic-scoped sign-up and sign-in, searchable doctor directory, 7-day IST slot picker (15-minute slots), booking holds, online or desk payments, cancellations, and live waiting-room token + ETA tracking. |
| **Receptionist** | Clinic-wide live queue board, walk-in creation, check-in, call next, complete consultation, `+15 min delay` announcements, appointments view, and clinic doctor list. |
| **Doctor** | Doctor-scoped live queue (sees only own patients), `Call next`, `+15 min delay`, appointments view, and self-service availability toggle (`Mark unavailable` on own row only). |
| **Clinic Owner** | Revenue and operational overview (`Collected Online`, `Due at Desk`, `Confirmed Bookings`, `Average Wait`, `Refunded`, `Refund Pending`, `Refund Failed`, `No-Shows`), daily confirmed volume chart, date-range filters (`Default`, `7D`, `30D`, `90D`, custom range), queue, appointments, team management, and paginated audit log. |

---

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

- **Auth & Session Boundary:** The React frontend communicates with Express through the Vite proxy using `HttpOnly` cookies rather than browser-exposed bearer tokens.
- **Tenant-Scoped Persistence:** Every authenticated operation derives `clinicId` from the signed-in session; client-supplied clinic identifiers are never trusted for authorization.
- **Thin SSE Invalidations:** Server-Sent Events emit lightweight `queue-changed` signals rather than full state payloads. Clients refetch from MongoDB on every signal and reconnect, keeping UI state aligned with database truth.
- **Payment Integration:** Order creation and refunds flow outward to Razorpay (or the local mock adapter), while asynchronous state changes arrive back through the signature-verified webhook handler at `/api/payments/webhook`.

---

## Engineering Highlights & Invariants

- **Strict Tenant Isolation**
  - `clinicId` comes exclusively from the authenticated user record.
  - Accessing another clinic's records returns `404` rather than leaking existence with `403`.
  - One email address belongs to one clinic.
- **Slot Locking & Hold Discipline**
  - A MongoDB partial unique index permits at most one active booking per doctor/time slot.
  - Unpaid booking holds expire after **10 minutes** and are capped at **2 unexpired active holds per patient**.
  - Clinic hours and queue days are evaluated in the clinic timezone (`09:00–17:00 IST`).
- **Payment Verification & Refund Safety**
  - Razorpay webhook signatures are verified against the raw request body.
  - Events are deduplicated, state transitions are conditional, and refund calls are idempotent.
  - Cancelled or expired bookings are **never revived**—late payments automatically trigger refunds instead of resurrecting released slots.
  - Amount or currency mismatches are logged under `payment.amount_mismatch` for manual review.
  - Failed cancel-time refunds remain in `refund_pending` until reception triggers **Retry refund**.
  - Cash bookings and unpaid walk-ins are tracked transparently under `dueDesk`.
- **Live Queue & ETA Engine**
  - Arrival-token ordering drives reception, doctor, and patient queue boards in real time.
  - Estimated wait times combine a rolling consultation average with announced doctor delays (e.g., `+15 min delay` / `Running 15 min late`).
  - Staff deactivation closes open SSE streams immediately; expired JWTs take effect on reconnect.
- **Auditability**
  - Key user and system transitions are recorded in a paginated clinic audit log—covering events such as `booking.created`, `booking.expired` (automated `System` actor), `payment.order_created`, `walkin.created`, `visit.checked_in`, and `visit.called`.

---

## Public Directory API

Read-only endpoints requiring no authentication:

- `GET /api/public/clinics` — list clinics available in the public directory.
- `GET /api/public/clinics/:slug/doctors` — list doctors and public metadata for a clinic slug.

Checking free slots and creating bookings require a patient session signed in to that clinic. Optional doctor portraits can be placed in `frontend/public/doctors/` (see the note inside that directory).

---

## Screenshots

| Login & Quick Demo Access | Doctor Profile & 7-Day Slot Picker |
| :---: | :---: |
| ![Login](screenshots/login.png) | ![Booking](screenshots/booking.png) |

| Patient Queue & Live ETA | Doctor-Scoped Queue Console |
| :---: | :---: |
| ![Patient Queue](screenshots/patient-queue.png) | ![Doctor](screenshots/doctor.png) |

### Reception Queue Board
Multi-doctor live queue showing waiting/in-consultation/not-arrived counts, SSE connection status, active `NOW SERVING` tokens, announced delays, check-in, and consultation controls.

![Reception Queue](screenshots/reception-queue.png)

### Clinic Owner Overview
Financial and operational breakdown (`Collected Online`, `Due at Desk`, refunds, no-shows, and `Daily confirmed volume`) with preset and custom date-range filters.

![Owner Overview](screenshots/owner-overview.png)

### Audit Log
Paginated per-clinic event log tracking both staff/patient actions and automated `System` expirations (`256 total` entries in the captured session).

![Audit Log](screenshots/audit-log.png)

---

## Verification Suite

All four automated verification scripts run against the live Docker Compose backend stack:

| Command | Scope | Checks |
| --- | --- | :---: |
| `verify:tenant` | Cross-tenant isolation and access boundaries | **42/42** |
| `verify:slot` | Partial unique index locking, 10-min holds, 2-hold cap, IST boundaries | **24/24** |
| `verify:payment` | Raw-body signatures, deduplication, late payments, idempotent refunds | **31/31** |
| `verify:queue` | Arrival tokens, SSE updates, ETA/delays, deactivation & caps | **36/36** |
| **Total** | | **133/133** |

Run the full suite (with `PAYMENTS_MODE=mock` in `.env` for payment checks):

```bash
docker compose exec backend npm run verify:tenant
docker compose exec backend npm run verify:slot
docker compose exec backend npm run verify:payment
docker compose exec backend npm run verify:queue
```

---

## Quick Start

1. Configure `.env` (copy from `.env.example` and set secrets; use `PAYMENTS_MODE=mock` for local suites).
2. Build and start the stack:

```bash
docker compose up --build -d --wait
```

3. Open `http://localhost:5173`.

### Seeded Clinics & Local Demo Accounts

The database seed creates three clinics: **`sunrise`**, **`lakeview`**, and **`apex-care`**.

- **Quick demo buttons** on the sign-in modal sign into **Sunrise Clinic** (`owner@`, `reception@`, `doctor@`, or `patient@` followed by `sunrise.demo`, password `Demo@12345`).
- **Patient sign-up** accepts clinic codes `sunrise`, `lakeview`, or `apex-care`.

> These are local demo credentials only—do not reuse them in any deployed environment.

When stopping your workspace without wiping seeded MongoDB data, run `docker compose stop` (avoid `-v`).

---

## Razorpay Test Mode Setup

1. Set `PAYMENTS_MODE=razorpay` and configure the three Razorpay/webhook keys in `.env`.
2. Enable **auto-capture** in your Razorpay Test Mode dashboard.
3. Expose `/api/payments/webhook` through a tunnel (e.g., `cloudflared`) and subscribe to:
   - `payment.captured`
   - `refund.processed`
   - `refund.failed`

---

## Honest Scope & Trade-offs

- The SSE connection map and the walk-in, check-in, and staff-deactivation locks are in memory. Running more than one replica requires shared pub/sub (for example Redis) and distributed locks.
- Automated suites run with `PAYMENTS_MODE=mock`. Live Razorpay Test Mode order creation and the checkout popup were smoke-tested with real Test Mode keys; payment capture and live webhook delivery were not completed.
- Fixed `09:00–17:00 IST` clinic hours, with no recurring schedule templates.
- Cash stays in `dueDesk` (there is no "Mark cash received" action), and unpaid walk-ins are included.
- A wrong amount or currency logs `payment.amount_mismatch` and needs a manual refund. A failed cancel-time refund stays `refund_pending` until the desk clicks "Retry refund".
- Deactivation closes open streams at once. An expired JWT takes effect on reconnect.
- The queue shows at most 50 doctors and 200 bookings per doctor, without pagination. Average wait covers scheduled bookings only.
- Audit entries are written after each change, not in the same transaction.

---

## License

Released under the [MIT License](LICENSE) — © 2027 Utkarsh Pandey.