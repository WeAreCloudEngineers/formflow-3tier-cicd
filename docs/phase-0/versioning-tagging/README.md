# Phase 0 — Section 2.2: Versioning, Tagging & Rollback Strategy

> **Official Prompt (Capstone Packet Pages 6–7):** *State exactly how images will be tagged (not just `'latest'`), how you'll know which tag is live in production at any moment, and your rollback procedure step by step.*

---

## 1. Immutable Image Tagging Strategy

### Decision: Hybrid Immutable Tag Format (Zero Bare `:latest` Pushes)
- **Options Considered:**
  1. `:latest` floating tag (explicitly disallowed — overwritten on every push, impossible to audit or roll back reliably).
  2. Pure Semantic Versioning (`v1.0.0`) — human-readable, but requires manual tag bumps on every commit and does not automatically map to an exact Git commit.
  3. Pure 7-char Git SHA (`a1b2c3d`) — exact commit traceability, but hard for humans to tell chronological order at a glance.
  4. **Hybrid Sequential + Commit SHA (`v1.0.<GITHUB_RUN_NUMBER>-<7_CHAR_GIT_SHA>`)**.
- **Selected Approach:** `v1.0.<GITHUB_RUN_NUMBER>-<7_CHAR_GIT_SHA>` (for example, `v1.0.14-a1b2c3d`), applied identically to both `${DOCKERHUB_USERNAME}/formflow-frontend` and `${DOCKERHUB_USERNAME}/formflow-backend`.
- **Reason for Selection:** Combines monotonic human readability (`14` came after `13`) with cryptographic Git commit traceability (`a1b2c3d`). Published tags are **never overwritten**, and our CI/CD workflow plus `deploy.sh`/`rollback.sh` explicitly reject bare `:latest`.
- **Operational Trade-off:** Docker Hub accumulates historical tags over time, requiring periodic registry retention cleanup after the demo.
- **Implementation Proof:** Docker Hub repository screenshots showing paired immutable tags (zero `:latest`) and `.github/workflows/ci-cd.yml` tag-generation step.

---

## 2. How Anyone Knows the Exact Live Production Version (4 Pillars)

We never rely on human memory or assume the most recently pushed Docker Hub image is what is running on the VM. Any team member can verify the exact running release via **4 independent, cross-checkable sources**:

1. **Public Application UI & API:** `docker-compose.yml` injects `APP_VERSION=${IMAGE_TAG}`. The FormFlow UI header/footer displays the live release badge, and `curl http://<PUBLIC_IP>/api/version` returns JSON with the active tag.
2. **Production VM Container Inspection:** `docker-compose.yml` parameterizes both images with `${IMAGE_TAG}`, so `docker ps` on the VM and `grep IMAGE_TAG /opt/formflow/.env` display the exact running immutable image references.
3. **GitHub Actions Deployment Logs & Summary:** Every CI/CD run logs the computed tag, commit SHA, actor, and post-deployment `/api/version` verification in the GitHub Actions Step Summary.
4. **Immutable VM Audit Log (`/opt/formflow/deploy_history.log`):** Both `deploy.sh` and `rollback.sh` append a structured audit line:
   ```text
   2026-12-08T10:15:00Z | DEPLOY   | v1.0.5-b7e91c2 | v1.0.4-a1b2c3d | github-actions:JzwylFSE
   2026-12-08T10:28:12Z | ROLLBACK | v1.0.4-a1b2c3d | v1.0.5-b7e91c2 | github-actions-rollback:JzwylFSE
   ```

Together these answer all **7 Deployment Traceability Questions**: *(1) Which Git commit built the image, (2) Which image was published, (3) When it was deployed, (4) Which tags are live right now, (5) Who/what initiated it, (6) Whether verification passed, and (7) Whether a rollback occurred.*

---

## 3. Safe Continuous Delivery Without a Second Staging Environment

### Decision: Pre-Deploy CI Gates + Post-Deploy Health/Version Verification
- **Options Considered:** (A) Pay for a second staging VM (rejected by client budget); (B) Deploy directly without tests; (C) Gate every push on automated CI checks + post-deploy verification + 1-command rollback.
- **Selected Approach:** Option C — three-stage pipeline in `.github/workflows/ci-cd.yml`:
  1. **CI Gate (before any push):** Installs deps, runs automated backend API tests (`npm test` covering `/api/health` 200/503, `/api/version`, `/api/forms`, `/api/submissions`), validates `docker compose config`, and verifies both `Dockerfile`s build. Any failure halts the release immediately.
  2. **Immutable Publish:** Builds and pushes both images with `v1.0.<RUN>-<SHA>` to Docker Hub.
  3. **SSH Deploy & Post-Deploy Gate:** Syncs Compose/scripts, runs `/opt/formflow/scripts/deploy.sh`, and verifies both internal and external `http://<VM_HOST>/api/health` (`200 OK` with `SELECT 1`) and `/api/version` matching the exact deployed tag.
- **Operational Trade-off:** Catches functional and container-startup bugs automatically, though environment-specific runtime surprises are caught right at post-deploy verification rather than in a separate staging VM — making fast rollback essential.
- **Implementation Proof:** Green GitHub Actions workflow run screenshots showing all 3 stages passing.

---

## 4. Step-by-Step Rollback Procedure

> **Core Principle:** Rollback redeploys **already-published known-good images** from Docker Hub / local Docker cache — it **never** rebuilds old source code and hopes the artifact is identical.

### Method A — Automated via GitHub Actions (`workflow_dispatch`)
1. Open GitHub → **Actions** → **FormFlow Production Rollback** → **Run workflow**.
2. Leave `target_tag` as `previous` (automatically reads `PREVIOUS_TAG` from `/opt/formflow/deploy_history.log`) or enter an explicit known-good tag (e.g., `v1.0.4-a1b2c3d`).
3. The workflow connects over SSH, executes `/opt/formflow/scripts/rollback.sh`, and verifies external Port 80 `/api/health` and `/api/version`.

### Method B — Direct on the Linux VM (Under 15 Seconds)
1. **Identify the last known-good tag:**
   ```bash
   tail -n 5 /opt/formflow/deploy_history.log
   ```
2. **Execute the rollback script** (updates `IMAGE_TAG` in `/opt/formflow/.env`, pulls/uses cached known-good images, runs `docker compose up -d --no-build --remove-orphans`, verifies health & version, and logs the rollback):
   ```bash
   cd /opt/formflow
   ./scripts/rollback.sh                # rolls back to PREVIOUS_TAG
   # OR explicitly:
   ./scripts/rollback.sh v1.0.4-a1b2c3d
   ```
3. **Independently verify recovery:**
   ```bash
   curl -fsS http://<PUBLIC_IP>/api/health
   curl -fsS http://<PUBLIC_IP>/api/version
   docker ps --format "table {{.Names}}\t{{.Image}}\t{{.Status}}"
   ```

---

## 5. Controlled Rollback Demo Plan & Database Schema Compatibility Risk

### Safe 8-Step Non-Destructive Rollback Test Sequence
1. Deploy **Release 1** (known-good, e.g. `v1.0.4-<sha1>`), submit a test form entry to PostgreSQL, and verify `/api/health` + `/api/version` + browser UI.
2. Record exact running frontend & backend tags (`docker ps` + `deploy_history.log`).
3. Deploy **Release 2** (`v1.0.5-<sha2>`) with a controlled, non-destructive fault (preserving the PostgreSQL volume intact).
4. Capture concrete symptom evidence (HTTP error / failed healthcheck / logs / screenshot).
5. Identify the last known-good tag (`v1.0.4-<sha1>`) from `deploy_history.log`.
6. Execute `./scripts/rollback.sh` (or GitHub Actions Rollback workflow).
7. Verify `/api/health` returns `200 OK`, `/api/version` & `docker ps` show `v1.0.4-<sha1>`, and the Release 1 form submission is still intact in PostgreSQL.
8. Save before/broken/restored screenshots in `screenshots/`.

### Critical Operational Risk: Application Rollback ≠ Database Rollback
Rolling back `formflow-frontend` and `formflow-backend` containers restores the previous application code, **not** the PostgreSQL schema or data stored inside `formflow_pgdata`. If Release `N+1` drops a column or adds a `NOT NULL` column without a default, rolling back to Release `N` can fail against the modified schema.

**Mitigation Policy for FormFlow:**
- All schema changes before demo day must follow **expand-and-contract (backward-compatible) migrations**: only additive nullable/defaulted columns or `CREATE TABLE IF NOT EXISTS` statements are allowed during rapid releases; destructive drops/renames are deferred until after the new app version is stable.
- Persistent database volume `formflow_pgdata` is never removed during deploy or rollback (`docker compose down -v` is strictly prohibited in production scripts).
