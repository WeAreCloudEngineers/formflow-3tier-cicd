# FormFlow — Production Incident Report

> **Capstone Requirement (Packet Page 7):** Diagnose, fix, and reflect on a production failure once the deployment is verified working, including concrete evidence across all 5 mandatory sections (*Symptom*, *Investigation Trail*, *Root Cause*, *Fix & Before/After Proof*, and *Design Reflection*).

---

## Incident Metadata
- **Incident Date & Time (UTC):** `2026-12-09 18:33 UTC` (Rollback completed `2026-12-10 08:50 UTC`)
- **Production Host:** `http://20.175.93.95` (Azure Ubuntu 22.04 LTS VM, `rg-formflow-prod`)
- **Last Known-Good Release (Release 1):** `v1.0.4-64fa8b9`
- **Affected Release (Release 2):** `v1.0.6-c8f2541` (GitHub Actions Run `#6` — `48374818521`)
- **Restored Release via Rollback:** `v1.0.4-64fa8b9` (GitHub Actions Rollback Run `#3` — `48508451121`, duration `19s`)
- **Investigator:** Jah'swill (`@JzwylFSE`, Group 1 Lead)

---

## 1. Symptom

Immediately after merging PR `#3` (`c8f2541`) to `main`, GitHub Actions **FormFlow CI/CD Pipeline #6** passed Job 1 (CI tests & build check) and Job 2 (Docker Hub push of `v1.0.6-c8f2541`), but **Job 3 (`Deploy to Linux VM over SSH & Verify Port 80`) failed** at the post-deployment `/api/health` gate after 40 seconds.

Opening **`http://20.175.93.95/`** in the browser loaded the static FormFlow shell (`200 OK`), while every `/api/*` request (`/api/health`, `/api/version`, `/api/forms`, `/api/submissions`) returned **`HTTP/1.1 502 Bad Gateway`**, causing the UI to display a red **`Degraded • API/DB Unreachable`** badge, **`Database Tier: Unavailable`**, and the error banner **`Failed to load data: Request failed (502)`**.

```text
$ curl -i -sS http://127.0.0.1/api/health
HTTP/1.1 502 Bad Gateway
Server: nginx/1.31.10
Date: Wed, 09 Dec 2026 18:36:25 GMT
Content-Type: text/html
Content-Length: 158

<html>
<head><title>502 Bad Gateway</title></head>
<body>
<center><h1>502 Bad Gateway</h1></center>
<hr><center>nginx/1.31.10</center>
</body>
</html>
```

- **Evidence Screenshots:**
  - Broken Port 80 UI (`502` banner & `Degraded` pill): [`screenshots/06b-broken-release-browser.png`](../screenshots/06b-broken-release-browser.png)
  - VM diagnostic output: [`screenshots/06c-broken-release-vm-diagnosis.png`](../screenshots/06c-broken-release-vm-diagnosis.png)

---

## 2. Investigation Trail

Checks were performed in chronological order to isolate the fault without touching or restarting PostgreSQL:

1. **Check 1 — Port 80 HTTP probe (`curl -i http://127.0.0.1/api/health`):**
   - *Observed:* Nginx (`nginx/1.31.10`) responded with `HTTP/1.1 502 Bad Gateway` while `/` served static HTML (`200 OK`).
   - *Ruled out / Ruled in:* **Ruled out** VM downtime, Azure NSG/UFW Port 80 blocking, and Nginx process crash. **Ruled in** an upstream communication failure between Nginx (`formflow-frontend`) and the backend container (`formflow-backend`).

2. **Check 2 — Container status & active tags (`docker ps` and `grep IMAGE_TAG /opt/formflow/.env`):**
   - *Observed:*
     ```text
     formflow-frontend   jzwylfse/formflow-frontend:v1.0.6-c8f2541   Up 3 minutes (healthy)   0.0.0.0:80->80/tcp
     formflow-backend    jzwylfse/formflow-backend:v1.0.6-c8f2541    Up 3 minutes (healthy)   3000/tcp
     formflow-db         postgres:15-alpine                          Up 21 hours (healthy)    5432/tcp
     ```
     `/opt/formflow/.env` showed `IMAGE_TAG=v1.0.6-c8f2541`, confirming the new release was active.
   - *Ruled out / Ruled in:* **Ruled out** crash-looping containers or an unstarted database. Notably, `formflow-db` had stayed up for 21 hours untouched during the app deployment.

3. **Check 3 — Direct internal Backend health check (`docker exec formflow-backend node -e "http://127.0.0.1:3000/api/health"`):**
   - *Observed:* `INTERNAL_STATUS=200` with `{"status":"ok","service":"formflow-backend","database":"connected","version":"v1.0.6-c8f2541"}`.
   - *Ruled out / Ruled in:* **Ruled out** a Backend crash, bad DB credentials, or PostgreSQL outage. Confirmed the Backend was healthy on internal port **`3000`** and connected to PostgreSQL.

4. **Check 4 — Nginx container error logs (`docker logs --tail=12 formflow-frontend`):**
   - *Observed:*
     ```text
     2026/12/09 18:36:25 [error] 30#30: *54 connect() failed (111: Connection refused) while connecting to upstream,
     client: 172.18.0.1, server: _, request: "GET /api/health HTTP/1.1", upstream: "http://172.18.0.2:5000/api/health", host: "127.0.0.1"
     ```
   - *Ruled out / Ruled in:* **Pinpointed root cause** — Nginx was attempting to reverse-proxy `/api/*` traffic to port **`5000`** on `formflow-backend` (`172.18.0.2:5000`) instead of port **`3000`**.

5. **Check 5 — PostgreSQL data integrity check (`psql` row counts):**
   - *Observed:* `forms_count = 2 | submissions_count = 1`.
   - *Ruled out / Ruled in:* Confirmed the incident was **strictly stateless/non-destructive** and all persisted user data in `formflow_pgdata` remained intact.

---

## 3. Root Cause

A misconfigured upstream port in `frontend/nginx.conf` (commit `bce8cb5` / release `v1.0.6-c8f2541`) directed Nginx's `/api/*` reverse proxy to `http://backend:5000` while the Node.js backend container listened on port `3000`, causing every proxied API connection to be refused (`111: Connection refused`) and surfaced to users as `HTTP 502 Bad Gateway`. Because the CI pipeline only ran unit tests against Express directly and the frontend container `HEALTHCHECK` only polled static `/`, the misconfiguration bypassed pre-deployment checks and reached production.

---

## 4. Fix & Before/After Proof

### Immediate Production Recovery (19-Second Rollback)
1. Triggered **GitHub Actions → FormFlow Production Rollback** (Run `#3`, `48508451121`) with `target_tag: v1.0.4-64fa8b9` (identified as the last verified known-good release in `/opt/formflow/deploy_history.log`).
2. `rollback.sh` updated `/opt/formflow/.env` to `v1.0.4-64fa8b9`, redeployed the already-published Docker Hub images (`docker compose up -d --no-build`), verified `/api/health` (`200 OK`) & `/api/version`, and appended the `ROLLBACK` audit entry in **19 seconds**.

### Permanent Code & Pipeline Fixes
1. Restored `set $backend_upstream http://backend:3000;` in `frontend/nginx.conf`.
2. Upgraded `frontend/Dockerfile` `HEALTHCHECK` from `http://127.0.0.1:80/` to `http://127.0.0.1:80/api/health` so Nginx fails its own healthcheck if backend proxying breaks.
3. Added a **full 3-container Docker Compose integration smoke test** in `.github/workflows/ci-cd.yml` (Job 1) so every PR/push must pass `curl http://127.0.0.1:8080/api/health` through Nginx before images are ever pushed to Docker Hub.
4. Hardened `scripts/deploy.sh` (logs `DEPLOY_FAILED` on failed healthchecks) and `scripts/rollback.sh` (automatically resolves the last verified `DEPLOY`/`ROLLBACK` tag rather than a placeholder like `v1.0.0-pending` when recovering immediately after an aborted deploy, and restores `.env` if `docker compose pull` fails).

### Before (Broken Release `v1.0.6-c8f2541`)
```text
HTTP/1.1 502 Bad Gateway (nginx/1.31.10)
upstream: "http://172.18.0.2:5000/api/health" -> connect() failed (111: Connection refused)
UI: Degraded • API/DB Unreachable | Failed to load data: Request failed (502)
```

### After (Restored Release `v1.0.4-64fa8b9`)
```text
NAMES               IMAGE                                       STATUS                   PORTS
formflow-frontend   jzwylfse/formflow-frontend:v1.0.4-64fa8b9   Up 3 minutes (healthy)   0.0.0.0:80->80/tcp
formflow-backend    jzwylfse/formflow-backend:v1.0.4-64fa8b9    Up 3 minutes (healthy)   3000/tcp
formflow-db         postgres:15-alpine                          Up 36 hours (healthy)    5432/tcp

/api/health  : {"status":"ok","service":"formflow-backend","database":"connected","version":"v1.0.4-64fa8b9",...}
/api/version : {"service":"formflow-backend","version":"v1.0.4-64fa8b9","environment":"production",...}
deploy_history.log:
  2026-12-08T21:10:05Z | DEPLOY   | v1.0.4-64fa8b9 | v1.0.0-pending | github-actions:JzwylFSE
  2026-12-10T08:50:42Z | ROLLBACK | v1.0.4-64fa8b9 | v1.0.0-pending | github-actions-rollback:JzwylFSE
PostgreSQL: forms_count = 2 | submissions_count = 1 (100% preserved)
```

- **Evidence Screenshots:**
  - Green GitHub Actions Rollback Run `#3` (`19s`): [`screenshots/07a-github-actions-rollback-success.png`](../screenshots/07a-github-actions-rollback-success.png)
  - Restored Port 80 UI (`v1.0.4-64fa8b9` + intact `Investor Demo Feedback` & `CJ` rows): [`screenshots/07b-restored-release-browser.png`](../screenshots/07b-restored-release-browser.png)
  - Restored VM verification (`docker ps`, `deploy_history.log`, PostgreSQL persistence): [`screenshots/07c-rollback-vm-verification.png`](../screenshots/07c-rollback-vm-verification.png)

---

## 5. Design Reflection

Our Phase 0 architecture dramatically accelerated diagnosis and recovery: separating Frontend, Backend, and PostgreSQL into independent containers meant `formflow-db` stayed up continuously for 36 hours with zero data loss, immutable tagging (`v1.0.4-64fa8b9` vs. `v1.0.6-c8f2541`) let us roll back in 19 seconds without rebuilding old source code, and the post-deployment `/api/health` gate in `deploy.sh` caught the 502 error immediately instead of silently marking the release green. However, Phase 0 left three real blind spots that allowed the misconfiguration to reach production and initially tripped up `rollback.sh previous`: (1) Job 1 CI only ran isolated mocked backend tests rather than booting the full 3-container Compose stack to test Nginx-to-Backend wiring; (2) the frontend container's `HEALTHCHECK` only checked static `GET /`, falsely reporting `formflow-frontend` as `(healthy)` even while `/api/*` returned `502`; and (3) `deploy.sh` exited on failure before logging an audit entry, causing `rollback.sh previous` to read the pre-Release-1 placeholder (`v1.0.0-pending`) until an explicit tag was supplied. Going forward, the design changes we embedded into the system — adding an ephemeral full-stack Compose smoke test in CI, pointing the frontend `HEALTHCHECK` at `/api/health`, logging `DEPLOY_FAILED` entries, and resolving `previous` against the latest verified `DEPLOY`/`ROLLBACK` tag — eliminate this entire class of proxy-wiring and aborted-deploy rollback failures before code ever reaches production.
