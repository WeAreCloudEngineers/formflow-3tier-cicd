# FormFlow — Dockerized 3-Tier App with Full CI/CD

**Cloud & DevOps Bootcamp — Group 1 Compulsory Capstone**  
A design-first, containerized 3-tier SaaS application (**FormFlow**) implementing strict container tier separation, immutable image versioning (`v1.0.<RUN>-<SHA>` — zero bare `:latest`), a GitHub Actions CI/CD deployment pipeline over SSH to a Linux VM exposed exclusively on **Port 80**, and a verified fast rollback procedure.

---

## Architecture Overview

![FormFlow 3-Tier CI/CD Architecture](docs/architecture.png)

* **Frontend Tier (`nginx:alpine`, Host Port `80:80` ONLY):** Public-facing entry point serving the FormFlow dashboard UI and reverse-proxying `/api/*` internally to `http://backend:3000` over `frontend_net`. Holds zero database credentials.
* **Backend Tier (`node:22-alpine`, Internal `:3000`):** Stateless Express API running as non-root `USER node`, exposing `/api/forms`, `/api/submissions`, `/api/health` (verifying `SELECT 1` on PostgreSQL), and `/api/version` (active `IMAGE_TAG`), with a zero-dependency inline Node `HEALTHCHECK`.
* **Database Tier (`postgres:15-alpine`, Internal `:5432`):** Isolated on `backend_net` (`internal: true`) with zero public host ports and persistent storage on Docker named volume `formflow_pgdata`.

> **Design-First Methodology:** Complete Phase 0 specifications live in [`docs/phase-0/`](docs/phase-0/README.md) ([2.1 Tier Boundaries](docs/phase-0/tier-boundaries/README.md), [2.2 Versioning & Rollback](docs/phase-0/versioning-tagging/README.md), [2.3 Secrets Plan](docs/phase-0/secrets-plan/README.md)).

---

## Repository Structure

```text
formflow-3tier-cicd/
├── .github/
│   ├── CODEOWNERS                       # Automated PR review routing (@JzwylFSE)
│   ├── pull_request_template.md         # Standard PR checklist
│   └── workflows/
│       ├── ci-cd.yml                    # CI tests -> immutable Docker Hub push -> SSH deploy -> Port 80 verify
│       └── rollback.yml                 # Manual workflow_dispatch rollback to previous or explicit tag
├── .env.example                         # Placeholder environment variables only (zero secrets)
├── .gitattributes                       # Enforces LF endings on shell scripts & workflows
├── .gitignore                           # Excludes .env, keys, logs, and node_modules
├── docker-compose.yml                   # 3-tier stack (frontend_net, backend_net, formflow_pgdata)
├── frontend/                            # Tier 1: Static FormFlow UI, Nginx Port 80 proxy & Dockerfile
├── backend/                             # Tier 2: Node 22 Express API, unit tests & Dockerfile
├── scripts/
│   ├── provision-vm.sh                  # Azure CLI Linux VM provisioning (Ports 80 & 22 only)
│   ├── setup-docker-vm.sh               # Ubuntu Docker + Compose + UFW bootstrap
│   ├── deploy.sh                        # Immutable tag deploy + health/version gate + audit log
│   ├── rollback.sh                      # Fast rollback to PREVIOUS_TAG or explicit tag
│   └── teardown-vm.sh                   # Clean cloud resource teardown
├── docs/
│   ├── architecture.png                 # 3-tier & CI/CD architecture diagram
│   ├── incident-report.md               # 5-part post-incident diagnosis, fix & Phase 0 reflection
│   └── phase-0/
│       ├── README.md                    # Shared Anchor Constants & Divergence Log
│       ├── tier-boundaries/             # Section 2.1
│       ├── versioning-tagging/          # Section 2.2
│       └── secrets-plan/                # Section 2.3
└── screenshots/                         # CI/CD deploy, Port 80 app, rollback & audit evidence
```

---

## Quick Start (Working From a Clean Clone)

### 1. Run Locally with Docker Compose
```bash
git clone https://github.com/WeAreCloudEngineers/formflow-3tier-cicd.git
cd formflow-3tier-cicd

# Create local .env from placeholder template (never commit .env)
cp .env.example .env
# Edit .env and set a local POSTGRES_PASSWORD + IMAGE_TAG (e.g., v1.0.0-local)

# Build and launch all 3 tiers (exposed on Port 80)
docker compose up --build -d

# Verify health, version, and running containers
curl http://localhost/api/health
curl http://localhost/api/version
docker ps
```
Open `http://localhost` in your browser to create forms and submit responses persisted in PostgreSQL.

### 2. Run Automated Backend CI Tests
```bash
cd backend
npm ci
npm test
```

---

## Production Deployment (Linux VM + GitHub Actions CI/CD)

1. **Provision Linux VM (Ports 80 & 22 ONLY):**
   ```bash
   ./scripts/provision-vm.sh
   ```
2. **Bootstrap Docker, UFW, and `/opt/formflow` on the VM:**
   ```bash
   scp scripts/setup-docker-vm.sh .env.example formflow_user@<PUBLIC_IP>:/tmp/
   ssh formflow_user@<PUBLIC_IP> "bash /tmp/setup-docker-vm.sh"
   # On VM: copy .env.example -> /opt/formflow/.env, set real DB secrets, and run:
   chmod 600 /opt/formflow/.env
   ```
3. **Configure GitHub Repository Secrets** (*Settings → Secrets and variables → Actions*):
   - `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` (scoped PAT)
   - `VM_HOST`, `VM_USER`, `VM_SSH_KEY`
4. **Ship Automatically:** Merge to `main` (or trigger **FormFlow CI/CD Pipeline** via `workflow_dispatch`). GitHub Actions runs tests, builds & pushes `v1.0.<RUN>-<SHA>` to Docker Hub (zero `:latest`), deploys over SSH, and verifies external `http://<PUBLIC_IP>/api/health` & `/api/version`.

---

## Checking the Live Version & Performing Rollback

### Verify Exact Live Production Version
```bash
curl -fsS http://<PUBLIC_IP>/api/version
ssh formflow_user@<PUBLIC_IP> "docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}' && tail -n 5 /opt/formflow/deploy_history.log"
```

### Execute Fast Rollback
- **Option 1 (GitHub Actions):** **Actions → FormFlow Production Rollback → Run workflow** (`target_tag: previous` or an explicit tag such as `v1.0.4-a1b2c3d`).
- **Option 2 (Direct on VM):**
  ```bash
  ssh formflow_user@<PUBLIC_IP> "/opt/formflow/scripts/rollback.sh"
  ```

---

## Verification Evidence & Incident Report

All deployment, rollback, persistence, and security proofs are archived in [`screenshots/`](screenshots/) alongside the complete 5-part post-incident diagnosis in [`docs/incident-report.md`](docs/incident-report.md):

| Evidence Artifact | Description |
| :--- | :--- |
| [`docs/architecture.png`](docs/architecture.png) | 3-tier topology, dual networks, `formflow_pgdata` volume, Port 80 entry point & CI/CD flow |
| [`screenshots/02a-docker-hub-frontend-tags.png`](screenshots/02a-docker-hub-frontend-tags.png) & [`02b-docker-hub-backend-tags.png`](screenshots/02b-docker-hub-backend-tags.png) | Docker Hub immutable tags (`v1.0.4-64fa8b9`, zero `:latest`) |
| [`screenshots/03-github-actions-deploy-success.png`](screenshots/03-github-actions-deploy-success.png) | Green GitHub Actions Run #4 (CI → Docker Hub push → SSH deploy → Port 80 verify) |
| [`screenshots/04-vm-docker-ps-and-env.png`](screenshots/04-vm-docker-ps-and-env.png) | Live `20.175.93.95` container health, `deploy_history.log`, internal network & DB row counts |
| [`screenshots/05-live-app-port-80.png`](screenshots/05-live-app-port-80.png) | Live Port 80 browser view (`http://20.175.93.95`, Release `v1.0.4-64fa8b9`, persisted PostgreSQL data) |
| [`screenshots/06b-broken-release-browser.png`](screenshots/06b-broken-release-browser.png) & [`06c-broken-release-vm-diagnosis.png`](screenshots/06c-broken-release-vm-diagnosis.png) | Controlled Release 2 (`v1.0.6-c8f2541`) `502 Bad Gateway` symptom & 4-step VM troubleshooting |
| [`screenshots/07a-github-actions-rollback-success.png`](screenshots/07a-github-actions-rollback-success.png), [`07b-restored-release-browser.png`](screenshots/07b-restored-release-browser.png) & [`07c-rollback-vm-verification.png`](screenshots/07c-rollback-vm-verification.png) | 19-second GitHub Actions Rollback back to `v1.0.4-64fa8b9` with PostgreSQL records 100% preserved |
| [`screenshots/08-secrets-and-firewall-audit.png`](screenshots/08-secrets-and-firewall-audit.png) | `chmod 600 .env`, UFW Ports 22 & 80 only, zero DB creds in frontend, clean `docker history` & Git |
| [`docs/incident-report.md`](docs/incident-report.md) | 5-part Incident Report (Symptom, Investigation Trail, Root Cause, Fix + Proof, Design Reflection) |

---

## Teardown (Clean Up Cloud Resources)

```bash
./scripts/teardown-vm.sh
```

---

## Contributing

All 22 contributors in Group 1 follow the 4-tier branching and Pull Request workflow documented in [CONTRIBUTING.md](CONTRIBUTING.md).
