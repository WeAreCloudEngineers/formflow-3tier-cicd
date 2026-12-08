# Phase 0 — Section 2.3: Secrets Handling Plan

> **Official Prompt (Capstone Packet Page 7):** *List every secret your app needs (DB password, API keys, etc.) and where each will live — explicitly state that none are hardcoded in a Dockerfile or committed to the repo.*

---

## 1. Explicit Zero-Hardcoding Commitment

**No secrets, passwords, access tokens, API keys, or SSH private keys are hardcoded in any `Dockerfile`, `docker-compose.yml`, application source file, deployment script, screenshot, public log, or committed `.env` file anywhere in this repository.**

- `.gitignore` explicitly excludes `.env`, `.env.*`, `*.pem`, `*.key`, `id_rsa`, `id_ed25519`, and `*.log`.
- Only `.env.example` — containing strictly non-sensitive placeholder strings — is committed to Git.
- Every Pull Request passes the mandatory Pre-Merge Checklist in `.github/pull_request_template.md` verifying zero credentials before merge.

---

## 2. Complete Secrets Inventory (Only Secrets FormFlow Actually Uses)

FormFlow requires **two distinct categories** of secrets — **Pipeline Secrets** (for GitHub Actions) and **Runtime Secrets** (for running containers on the Linux VM). Unused third-party API keys are intentionally omitted.

| Secret Name | Category | Purpose | Consumer | Storage Location | How It Is Supplied |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DOCKERHUB_USERNAME` | Pipeline | Registry namespace & login username | GitHub Actions (`build-and-push`) | GitHub Repository Encrypted Secrets | `${{ secrets.DOCKERHUB_USERNAME }}` |
| `DOCKERHUB_TOKEN` | Pipeline | Scoped Docker Hub Personal Access Token (push images) | GitHub Actions (`build-and-push`) | GitHub Repository Encrypted Secrets | `${{ secrets.DOCKERHUB_TOKEN }}` |
| `VM_HOST` | Pipeline | Production Linux VM public IP address | GitHub Actions (`deploy`, `rollback`) | GitHub Repository Encrypted Secrets | `${{ secrets.VM_HOST }}` |
| `VM_USER` | Pipeline | Linux SSH deploy username | GitHub Actions (`deploy`, `rollback`) | GitHub Repository Encrypted Secrets | `${{ secrets.VM_USER }}` |
| `VM_SSH_KEY` | Pipeline | Dedicated Ed25519 private key for SSH deploy | GitHub Actions (`deploy`, `rollback`) | GitHub Repository Encrypted Secrets | Written to ephemeral `~/.ssh/formflow_deploy_key` (`chmod 600`) and deleted in `if: always()` |
| `POSTGRES_DB` | Runtime | PostgreSQL database name | `backend` & `db` containers | `/opt/formflow/.env` on Linux VM (`chmod 600`) | Injected at runtime by `docker compose` |
| `POSTGRES_USER` | Runtime | PostgreSQL application role username | `backend` & `db` containers | `/opt/formflow/.env` on Linux VM (`chmod 600`) | Injected at runtime by `docker compose` |
| `POSTGRES_PASSWORD` | Runtime | PostgreSQL password authenticating Backend → DB | `backend` & `db` containers | `/opt/formflow/.env` on Linux VM (`chmod 600`) | Injected at runtime by `docker compose` (`${POSTGRES_PASSWORD:?...}`) |

### Configuration vs. Secrets Distinction
Non-sensitive runtime configuration values (`BACKEND_PORT=3000`, `NODE_ENV=production`, `DB_HOST=db`, `DB_PORT=5432`, `IMAGE_TAG`) are **configuration**, not secrets, and may safely appear in logs, `/api/version`, or `.env.example`. Sensitive credentials (`POSTGRES_PASSWORD`, `DOCKERHUB_TOKEN`, `VM_SSH_KEY`) are **secrets** and must never be printed in logs or committed.

---

## 3. Why Docker Build Arguments (`ARG`) Are NOT Used for Secrets

### Decision: Strictly Separate Build-Time Configuration from Runtime Secrets
- **Options Considered:** (A) Pass DB password or tokens via `docker build --build-arg`; (B) Inject secrets exclusively at container runtime via VM `.env` and GitHub Actions Secrets.
- **Selected Approach:** Option B — zero secrets in Dockerfiles or `ARG` instructions.
- **Reason for Selection:** Docker `ARG` values are recorded in image build metadata and visible via `docker history --no-trunc`. Any credential passed during `docker build` risks leaking permanently into a public or shared Docker Hub image layer.
- **Operational Trade-off:** Requires one-time provisioning of `/opt/formflow/.env` on the Linux VM before the first deployment, which is documented in `scripts/setup-docker-vm.sh`.
- **Implementation Proof:** `docker history --no-trunc <image>` shows zero credential values; both `frontend/Dockerfile` and `backend/Dockerfile` contain zero `ARG`/`ENV` secrets.

---

## 4. Least Privilege, Network Hardening & Leak Rotation Plan

### Least-Privilege Boundary Matrix
- **Frontend (`nginx:alpine`):** Receives **zero** database credentials and is attached only to `frontend_net`.
- **Backend (`node:22-alpine`):** Runs as non-root `USER node`; receives only the runtime DB variables needed to connect to `db:5432` over `backend_net`.
- **Database (`postgres:15-alpine`):** Attached only to `backend_net` (`internal: true`) with zero host ports published.
- **Linux VM Firewall (Cloud NSG + UFW):** Permits **Port 80 (HTTP)** and **Port 22 (SSH)** ONLY. Port `5432` (PostgreSQL) and Port `3000` (Backend) are blocked from external access.
- **Docker Hub Auth:** Uses a scoped Personal Access Token (Read & Write), never the account password.

### Emergency Secret Rotation Runbook (If Any Secret Leaks)
1. **Docker Hub Token leaked:** Immediately revoke the PAT in Docker Hub Account Settings → generate a new scoped PAT → update `DOCKERHUB_TOKEN` in GitHub Repository Secrets.
2. **SSH Key leaked:** Remove the compromised public key from `~/.ssh/authorized_keys` on the VM → generate a fresh `ed25519` keypair → install new public key on VM → update `VM_SSH_KEY` in GitHub Secrets.
3. **DB Password leaked:** Rotate password inside PostgreSQL (`ALTER USER formflow_user WITH PASSWORD '<new>';`) → update `POSTGRES_PASSWORD` in `/opt/formflow/.env` (`chmod 600`) → recreate backend container (`docker compose up -d --no-build backend`).

---

## 5. Verification & Audit Checklist (Run Before Submission)

```bash
# 1. Confirm .env is never tracked in Git
git ls-files | grep -E '(^|/)\.env$' || echo "PASS: .env not tracked"

# 2. Confirm zero secrets in Docker image history
docker history --no-trunc "${DOCKERHUB_USERNAME}/formflow-backend:${IMAGE_TAG}" | grep -iE 'password|token|secret' || echo "PASS: clean image history"

# 3. Confirm restricted permissions on production VM .env
stat -c "%a %n" /opt/formflow/.env   # Expected: 600 /opt/formflow/.env

# 4. Confirm Frontend container has zero DB credentials
docker exec formflow-frontend env | grep -i POSTGRES || echo "PASS: Frontend has zero DB creds"
```
