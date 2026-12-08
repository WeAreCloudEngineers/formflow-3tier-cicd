# Phase 0 — Section 2.1: Tier Boundaries & Architecture

> **Official Prompt (Capstone Packet Page 6):** *Sketch (describe or diagram) what belongs in the frontend container, the backend container, and the database, and why each is its own container rather than combined.*

---

## 1. System Topology & Communication Path

**Visual Architecture Diagram:** [`docs/architecture.png`](../../architecture.png)

```text
Internet (Public HTTP — Port 80 ONLY)
   │
   ▼
┌──────────────────────────────────────────────────────────┐
│  1. Frontend Container: nginx:alpine (host 80:80)        │
│     • Serves static FormFlow UI (HTML/CSS/JS)            │
│     • Reverse-proxies /api/* -> http://backend:3000      │
│     • Displays live release badge from /api/version      │
│     • ZERO database credentials or direct DB access      │
└───────────────────────────┬──────────────────────────────┘
                            │  frontend_net (Docker bridge)
                            ▼
┌──────────────────────────────────────────────────────────┐
│  2. Backend Container: node:22-alpine (internal :3000)   │
│     • Express REST API (/api/forms, /api/submissions)    │
│     • Input validation, business rules & SQL queries     │
│     • /api/health (executes SELECT 1 on PostgreSQL)      │
│     • /api/version (returns active IMAGE_TAG)            │
│     • No public host port published                      │
└───────────────────────────┬──────────────────────────────┘
                            │  backend_net (internal: true)
                            ▼
┌──────────────────────────────────────────────────────────┐
│  3. Database Container: postgres:15-alpine (int. :5432)  │
│     • Official maintained image (no custom Dockerfile)   │
│     • Relational tables: forms, submissions              │
│     • Persisted in Docker named volume: formflow_pgdata  │
│     • ZERO public host ports; isolated from internet     │
└──────────────────────────────────────────────────────────┘
```

**End-to-End Request Flow:**  
`User Browser → Nginx Frontend (:80) → Backend API (backend:3000) → PostgreSQL (db:5432) → Backend → Frontend → User`

---

## 2. What Belongs in Each Container

### Tier 1 — Frontend (`frontend/`, `nginx:alpine`)
- **Belongs here:** Static presentation assets (`index.html`, `styles.css`, `app.js`) for creating forms, listing forms, submitting responses, and viewing the live version badge; plus `nginx.conf` serving `/` and reverse-proxying `/api/*` to `http://backend:3000` using Docker's embedded DNS (`127.0.0.11`).
- **Does NOT belong here:** Business logic, SQL queries, database credentials, or direct connections to PostgreSQL.

### Tier 2 — Backend (`backend/`, `node:22-alpine`)
- **Belongs here:** Stateless Node.js 22 Express API (`src/server.js`, `src/app.js`, `src/db.js`), payload validation, CRUD routes (`/api/forms`, `/api/submissions`), live database-aware healthcheck (`/api/health` running `SELECT 1`), version traceability endpoint (`/api/version`), and zero-dependency inline Node `HEALTHCHECK`.
- **Does NOT belong here:** Static HTML/CSS serving, persistent database files, or hardcoded credentials.

### Tier 3 — Database (`postgres:15-alpine`)
- **Belongs here:** Durable relational storage (`forms` and `submissions` tables linked by `form_id` foreign key) stored on the Docker named volume `formflow_pgdata` mounted at `/var/lib/postgresql/data`. Uses the official maintained `postgres:15-alpine` image rather than building and publishing a custom DB image.
- **Does NOT belong here:** Application code, HTTP routing, or public port mappings.

---

## 3. Why Three Separate Containers (Not Combined)

1. **Separation of Responsibility:** Presentation (Nginx), business logic (Node.js), and durable data storage (PostgreSQL) each have distinct runtimes, failure modes, and lifecycles.
2. **Stateful vs. Stateless Isolation:** Frontend and Backend are stateless and replaced on every CI/CD deploy or rollback, while PostgreSQL state persists safely in `formflow_pgdata` untouched by app redeployments.
3. **Operational & Network Isolation (Port 80 Rule):** Only Nginx publishes host Port `80:80`. Splitting traffic across `frontend_net` and `backend_net` (`internal: true`) guarantees neither the internet nor a compromised frontend container can reach PostgreSQL (`:5432`) directly.
4. **Independent Changes & Configuration:** Each service maintains its own dependencies, runtime environment variables, and healthcheck (`running` ≠ healthy), so UI updates do not require rebuilding or restarting the database.
5. **Maintainability & Troubleshooting:** Logs (`docker logs formflow-backend`), health status (`docker ps`), and resource usage can be inspected per tier during an incident.

*(Note: Logical 3-tier separation does not require 3 physical servers — all 3 containers run on a single Ubuntu Linux VM orchestrated by Docker Compose.)*

---

## 4. Key Phase 0 Design Decisions (§9 Reasoning Structure)

### Decision 1: Application Scope & Tech Stack
- **Options Considered:** (A) Full React/Next.js + Kubernetes microservices; (B) Static HTML/CSS/JS on `nginx:alpine` + Node.js 22 Express API + `postgres:15-alpine` orchestrated by Docker Compose.
- **Selected Approach:** Option B — simple, genuine FormFlow SaaS (create/list/submit forms) on Nginx + Node 22 + PostgreSQL 15 via Docker Compose.
- **Reason for Selection:** Matches the exact required stack (Docker, Docker Compose, Docker Hub, GitHub Actions, Linux VM), builds fast in CI, has zero unnecessary complexity, and every contributor can explain every line during the live demo.
- **Operational Trade-off:** Vanilla JS lacks client-side routing/framework abstractions for large UIs, which is acceptable for a focused 2-week investor demo.
- **Implementation Proof:** `frontend/Dockerfile`, `backend/Dockerfile`, `docker-compose.yml`, and live form creation + submission persisted across container restarts.

### Decision 2: Port 80 Public Entry Point & Reverse Proxy
- **Options Considered:** (A) Expose Frontend on `:3000` and Backend on `:5000`; (B) Expose ONLY Nginx on host `80:80` and reverse-proxy `/api/*` internally to `backend:3000`.
- **Selected Approach:** Option B — Nginx reverse proxy on `80:80` only.
- **Reason for Selection:** Satisfies Evaluation Criterion #3 (*"The IP address must NOT include ports aside from port 80"*), avoids browser CORS issues, and hides internal backend/DB ports from the public internet.
- **Operational Trade-off:** Plain HTTP on Port 80 lacks TLS encryption (acceptable per capstone brief; real production adds Port 443 TLS termination at the reverse proxy).
- **Implementation Proof:** Browser access at `http://<PUBLIC_IP>` (no port), `docker ps` showing only `0.0.0.0:80->80/tcp`, and NSG/UFW rules permitting only Ports 80 & 22.

### Decision 3: Database Persistence & Hosting
- **Options Considered:** (A) Ephemeral container filesystem; (B) Host bind mount; (C) Docker named volume (`formflow_pgdata`) on a single Ubuntu 22.04 LTS Azure VM.
- **Selected Approach:** Option C — Docker named volume `formflow_pgdata` on one Linux VM (`scripts/provision-vm.sh` & `scripts/teardown-vm.sh`).
- **Reason for Selection:** Named volumes are managed cleanly by Docker with consistent permissions across restarts, upgrades, and rollbacks, while keeping cost lean (one VM, no paid managed DB or staging VM).
- **Operational Trade-off:** Single-VM deployment is a single point of failure; mitigated by documented provisioning/teardown scripts and volume-backed persistence.
- **Implementation Proof:** Form records created before a deployment/rollback remain intact afterward; `docker volume inspect formflow_pgdata`.
