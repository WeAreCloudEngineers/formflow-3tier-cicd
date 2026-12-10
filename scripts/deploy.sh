#!/usr/bin/env bash
set -euo pipefail

# FormFlow Production Deployment Script
# Usage: ./scripts/deploy.sh <IMMUTABLE_IMAGE_TAG> [INITIATOR]

NEW_TAG="${1:-}"
INITIATOR="${2:-manual-ssh}"
APP_DIR="${FORMFLOW_DIR:-/opt/formflow}"
ENV_FILE="${APP_DIR}/.env"
HISTORY_LOG="${APP_DIR}/deploy_history.log"

if [[ -z "${NEW_TAG}" ]]; then
  echo "ERROR: Missing image tag. Usage: $0 <v1.0.RUN-SHA> [initiator]" >&2
  exit 1
fi

if [[ "${NEW_TAG}" == "latest" ]]; then
  echo "ERROR: Deploying bare ':latest' tag is strictly prohibited by Phase 0 Section 2.2." >&2
  exit 1
fi

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: ${ENV_FILE} not found. Copy .env.example to ${ENV_FILE}, fill runtime secrets, and chmod 600." >&2
  exit 1
fi

chmod 600 "${ENV_FILE}"
cd "${APP_DIR}"

PREVIOUS_TAG="$(grep -E '^IMAGE_TAG=' "${ENV_FILE}" | tail -n 1 | cut -d '=' -f2- || echo "none")"

echo "==> Deploying FormFlow release: ${NEW_TAG} (previous: ${PREVIOUS_TAG})"

# Update IMAGE_TAG in .env cleanly without touching any DB secrets
if grep -qE '^IMAGE_TAG=' "${ENV_FILE}"; then
  sed -i "s|^IMAGE_TAG=.*|IMAGE_TAG=${NEW_TAG}|" "${ENV_FILE}"
else
  echo "IMAGE_TAG=${NEW_TAG}" >> "${ENV_FILE}"
fi

echo "==> Pulling immutable images from Docker Hub..."
docker compose pull frontend backend

echo "==> Updating containers via Docker Compose..."
docker compose up -d --no-build --remove-orphans

echo "==> Waiting for Port 80 /api/health to report 200 OK..."
HEALTH_OK=false
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1/api/health > /tmp/formflow_health.json 2>/dev/null; then
    HEALTH_OK=true
    break
  fi
  sleep 2
done

if [[ "${HEALTH_OK}" != "true" ]]; then
  TIMESTAMP="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  echo "${TIMESTAMP} | DEPLOY_FAILED | ${NEW_TAG} | ${PREVIOUS_TAG} | ${INITIATOR}" >> "${HISTORY_LOG}"
  echo "ERROR: Post-deployment health check failed after 40s! Logged DEPLOY_FAILED." >&2
  docker compose ps >&2
  docker compose logs --tail=40 frontend backend >&2
  exit 1
fi

LIVE_VERSION_JSON="$(curl -fsS http://127.0.0.1/api/version)"
if [[ "${LIVE_VERSION_JSON}" != *"${NEW_TAG}"* ]]; then
  TIMESTAMP="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  echo "${TIMESTAMP} | DEPLOY_FAILED | ${NEW_TAG} | ${PREVIOUS_TAG} | ${INITIATOR}" >> "${HISTORY_LOG}"
  echo "ERROR: /api/version mismatch! Expected ${NEW_TAG}, got: ${LIVE_VERSION_JSON}" >&2
  exit 1
fi

TIMESTAMP="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
echo "${TIMESTAMP} | DEPLOY | ${NEW_TAG} | ${PREVIOUS_TAG} | ${INITIATOR}" >> "${HISTORY_LOG}"

echo "==> Deployment verified!"
echo "Health : $(cat /tmp/formflow_health.json)"
echo "Version: ${LIVE_VERSION_JSON}"
docker ps --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}"
