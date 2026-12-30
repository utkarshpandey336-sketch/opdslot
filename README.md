# OPDSlot
Multi-tenant clinic and live OPD queue (Phases 1-2: auth, tenancy, audit log, slot holds, walk-ins).

Run: `docker compose up --build`, then open http://localhost:5173 and pick a demo role.

Verify: `docker compose up --build -d --wait`, then `docker compose exec backend npm run verify:tenant` and `npm run verify:slot` the same way.
