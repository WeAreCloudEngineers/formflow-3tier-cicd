# FormFlow — Dockerized 3-Tier App with Full CI/CD

**Cloud & DevOps Bootcamp — Group 1 Compulsory Capstone**  
A design-first, containerized 3-tier SaaS application (**FormFlow**) implementing strict container tier separation, immutable image versioning, a GitHub Actions CI/CD deployment pipeline over SSH to a Linux VM exposed on Port 80, and a verified fast rollback procedure.

---

## Project Overview

This repository houses the Phase 0 design documentation, Dockerfiles, Docker Compose stack, GitHub Actions CI/CD workflow, operational scripts, and deployment/rollback verification evidence for the FormFlow 3-tier architecture:

* **Frontend Tier (Nginx):** Public-facing entry point exposed exclusively on Port 80, serving the FormFlow UI and reverse-proxying `/api/*` traffic internally to the Backend Tier.
* **Backend Tier (API):** Stateless application service running on an internal Docker network, exposing application routes alongside `/api/health` and `/api/version`.
* **Database Tier (PostgreSQL):** Strictly isolated persistent data store backed by a Docker named volume, reachable only from the Backend Tier with no public host ports.

> **Methodology:** This project follows a **Design-First (Phase 0)** approach. All container tier boundaries, immutable versioning/tagging strategies (no bare `:latest` tags), rollback procedures, and secrets handling plans are reviewed and approved before any container images or pipelines are built.

---

## Architecture Diagram

*(Updated upon completion of Phase 0 — Section 2.1)*

![FormFlow 3-Tier CI/CD Architecture](docs/architecture.png)

---

## Repository Structure

```text
formflow-3tier-cicd/
├── .github/
│   ├── CODEOWNERS                       # Automated review routing
│   ├── pull_request_template.md         # Standard PR checklist
│   └── workflows/                       # GitHub Actions CI/CD & rollback pipelines
├── .env.example                         # Placeholder environment variables (no secrets)
├── .gitignore                           # Blocks credentials, keys, and local build noise
├── CONTRIBUTING.md                      # Official Group 1 4-tier Git workflow
├── README.md                            # Project overview, setup, and rollback guide
├── frontend/                            # Tier 1: Static UI, Nginx reverse proxy & Dockerfile
├── backend/                             # Tier 2: API service, health/version endpoints & Dockerfile
├── scripts/                             # VM provisioning, deployment & rollback automation
├── docs/
│   ├── incident-report.md               # Failure diagnosis, fix & Phase 0 design reflection
│   └── phase-0/
│       ├── tier-boundaries/             # Section 2.1: Container separation & diagram
│       ├── versioning-tagging/          # Section 2.2: Immutable tagging & rollback runbook
│       └── secrets-plan/                # Section 2.3: Secrets inventory & storage plan
└── screenshots/                         # CI/CD deploy, Port 80 app & rollback evidence
```

---

## Contributing

All 22 contributors in Group 1 must follow the 4-tier branching and Pull Request workflow documented in [CONTRIBUTING.md](CONTRIBUTING.md).
