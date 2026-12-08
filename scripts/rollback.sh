#!/usr/bin/env bash
set -euo pipefail

# FormFlow Fast Rollback Script
# Usage:
#   ./scripts/rollback.sh              # Automatically rolls back to PREVIOUS_TAG from deploy_history.log
#   ./scripts/rollback.sh <KNOWN_TAG>  # Rolls back to a specific immutable tag

TARGET_TAG="${1:-}"
INITIATOR="${2:-manual-rollback}"
APP_DIR="${FORMFLOW_DIR:-/opt/formflow}"
ENV_FILE="${APP_DIR}/.env"
HISTORY_LOG="${APP_DIR}/deploy_history.log"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: ${ENV_FILE} not found." >&2
  exit 1
fi

cd "${APP_DIR}"
CURRENT_TAG="$(grep -E '^IMAGE_TAG=' "${ENV_FILE}" | tail -n 1 | cut -d '=' -f2- || echo "unknown")"

if [[ -z "${TARGET_TAG}" || "${TARGET_TAG}" == "previous" ]]; then
  if [[ ! -f "${HISTORY_LOG}" ]]; then
    echo "ERROR: No target tag supplied and ${HISTORY_LOG} does not exist." >&2
    exit 1
  fi
  # Format: TIMESTAMP | ACTION | NEW_TAG | PREVIOUS_TAG | INITIATOR
  TARGET_TAG="$(tail -n 1 "${HISTORY_LOG}" | awk -F'|' '{gsub(/^[ \t]+|[ \t]+$/, "", $4); print $4}')"
fi

if [[ -z "${TARGET_TAG}" || "${TARGET_TAG}" == "none" || "${TARGET_TAG}" == "latest" ]]; then
  echo "ERROR: Invalid rollback target tag: '${TARGET_TAG}'." >&2
  exit 1
fi

echo "==> Rolling back FormFlow from ${CURRENT_TAG} -> ${TARGET_TAG} (redeploying published images, zero rebuild)..."

sed -i "s|^IMAGE_TAG=.*|IMAGE_TAG=${TARGET_TAG}|" "${ENV_FILE}"
chmod 600 "${ENV_FILE}"

docker compose pull frontend backend
docker compose up -d --no-build --remove-orphans

echo "==> Verifying rolled-back release via /api/health and /api/version..."
HEALTH_OK=false
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1/api/health > /tmp/formflow_health.json 2>/dev/null; then
    HEALTH_OK=true
    break
  fi
  sleep 2
done

if [[ "${HEALTH_OK}" != "true" ]]; then
  echo "ERROR: Rollback health check failed!" >&2
  docker compose ps >&2
  exit 1
fi

LIVE_VERSION_JSON="$(curl -fsS http://127.0.0.1/api/version)"
if [[ "${LIVE_VERSION_JSON}" != *"${TARGET_TAG}"* ]]; then
  echo "ERROR: Rollback version mismatch! Expected ${TARGET_TAG}, got: ${LIVE_VERSION_JSON}" >&2
  exit 1
fi

TIMESTAMP="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
echo "${TIMESTAMP} | ROLLBACK | ${TARGET_TAG} | ${CURRENT_TAG} | ${INITIATOR}" >> "${HISTORY_LOG}"

echo "==> Rollback SUCCEEDED!"
echo "Health : $(cat /tmp/formflow_health.json)"
echo "Version: ${LIVE_VERSION_JSON}"
docker ps --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}"
