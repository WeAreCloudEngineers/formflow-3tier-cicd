# FormFlow — Phase 0 Shared Anchor Constants & Writing Standard

> **Design-First Rule:** *"A system that happens to work is not the same as a system that was designed."*  
> All three Phase 0 sub-groups **must** align on the locked constants below so our Tier Boundaries (2.1), Versioning & Rollback Strategy (2.2), and Secrets Handling Plan (2.3) fit together cleanly when we move into implementation.

---

## 1. Locked Architecture & Naming Constants

| Parameter | Locked Value |
| :--- | :--- |
| **Application Scope** | **FormFlow** — create, list, and submit forms (`Customer Feedback` demo flow) + live version badge in UI footer |
| **Tier 1 — Frontend** | Static HTML/CSS/JS served by `nginx:alpine`, bound to host **`80:80` ONLY**, reverse-proxying `/api/*` → `http://backend:3000` |
| **Tier 2 — Backend** | `node:22-alpine` + Express + `pg` (`:3000`, internal only) exposing `/api/forms`, `/api/submissions`, `/api/health` (`SELECT 1` on DB), `/api/version` |
| **Tier 3 — Database** | Official `postgres:15-alpine` (`:5432`, internal only — no custom DB Dockerfile), tables `forms` & `submissions`, named volume `formflow_pgdata` |
| **Docker Networks** | `frontend_net` (Frontend ↔ Backend) and `backend_net` (`internal: true`, Backend ↔ `db:5432`) |
| **Docker Hub Repositories** | `${DOCKERHUB_USERNAME}/formflow-frontend` and `${DOCKERHUB_USERNAME}/formflow-backend` |
| **Immutable Image Tag** | `v1.0.<GITHUB_RUN_NUMBER>-<7_CHAR_GIT_SHA>` (e.g. `v1.0.4-a1b2c3d`) — **zero bare `:latest` pushes** |
| **Live Version Verification** | 4 pillars: `GET /api/version` + UI badge, `docker ps` & `/opt/formflow/.env`, GitHub Actions deploy logs, `/opt/formflow/deploy_history.log` |
| **Pipeline Secrets (GitHub)** | `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `VM_HOST`, `VM_USER`, `VM_SSH_KEY` |
| **Runtime Secrets (VM `.env`)** | `/opt/formflow/.env` (`chmod 600`): `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` |
| **Rollback Mechanism** | `./scripts/rollback.sh [TAG]` on VM + `.github/workflows/rollback.yml` (`workflow_dispatch`) redeploying already-published images |
| **Linux VM & Firewall** | Single Ubuntu LTS VM at `/opt/formflow`; Firewall allows **Port 80 (HTTP)** & **Port 22 (SSH)** ONLY (Port 5432 blocked publicly) |

---

## 2. Mandatory Reasoning Template (Use in Every Phase 0 Doc)

Structure each major design decision in your Markdown file using these 6 headings:

```markdown
### Decision: <Short Decision Title>
- **Options Considered:** <Option A vs. Option B vs. Option C>
- **Selected Approach:** <What we chose>
- **Reason for Selection:** <Why this best satisfies FormFlow's brief & constraints>
- **Operational Trade-off:** <Honest limitation or risk of this choice>
- **Implementation Proof:** <Exact command, endpoint, log, or screenshot that proves this decision was followed>
```

---

## 3. Divergence Log (Update If Implementation Differs From Phase 0)

> *"Build to the decisions you justified in Phase 0. If your build diverges from your worksheet, add a one-line note explaining why — that's normal and fine, silence is not."*

| Date | Section | Phase 0 Plan | Actual Implementation | Reason for Divergence |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-08 | 2.1 / Infra | `uksouth` / `Standard_B2s` / `azureuser` | `canadaeast` / `Standard_B2als_v2` (2 vCPU, 4 GiB RAM) / `formflow_user` | Shared Azure subscription reached 4-vCPU regional quota in `southafricanorth`; `canadaeast` provided fresh quota with equivalent 2 vCPU / 4 GiB specs. |
| 2026-12-08 | 2.1 / Compose | Static `ports: ["80:80"]` | `ports: ["${FRONTEND_PORT:-80}:80"]` | Keeps production Linux VM strictly on Port 80 by default while allowing local Windows developers to run Compose when host Port 80 is occupied. |
| 2026-12-10 | 2.2 / CI & Rollback | Unit-only CI + static `/` frontend `HEALTHCHECK` + column-4 `previous` lookup | Added full 3-tier Compose integration smoke test in CI, pointed frontend `HEALTHCHECK` to `/api/health`, logged `DEPLOY_FAILED`, and hardened `rollback.sh` to resolve the last verified `DEPLOY`/`ROLLBACK` tag | Post-incident design hardening from [`docs/incident-report.md`](../incident-report.md) after Release 2 (`v1.0.6-c8f2541`) exposed a proxy port mismatch and aborted-deploy `previous` edge case. |
