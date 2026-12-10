#!/usr/bin/env bash
set -euo pipefail

# FormFlow Fast Rollback Script
# Usage:
#   ./scripts/rollback.sh              # Automatically restores the last verified known-good tag from deploy_history.log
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
  # Scan newest-to-oldest for the most recent VERIFIED release (DEPLOY or ROLLBACK)
  # that differs from CURRENT_TAG and is not a placeholder ('none', 'latest', '*-pending').
  # This handles both rolling back a healthy release AND recovering right after a failed deploy.
  TARGET_TAG="$(tac "${HISTORY_LOG}" | awk -F'|' -v cur="${CURRENT_TAG}" '
    {
      action=$2; tag=$3;
      gsub(/^[ \t]+|[ \t]+$/, "", action);
      gsub(/^[ \t]+|[ \t]+$/, "", tag);
      if ((action == "DEPLOY" || action == "ROLLBACK") && tag != "" && tag != cur && tag != "none" && tag != "latest" && tag !~ /-pending$/) {
        print tag;
        exit;
      }
    }
  ')"
fi

if [[ -z "${TARGET_TAG}" || "${TARGET_TAG}" == "none" || "${TARGET_TAG}" == "latest" || "${TARGET_TAG}" == *-pending ]]; then
  echo "ERROR: Could not resolve a valid immutable rollback target tag (got: '${TARGET_TAG}'). Pass an explicit tag." >&2
  exit 1
fi

echo "==> Rolling back FormFlow from ${CURRENT_TAG} -> ${TARGET_TAG} (redeploying published images, zero rebuild)..."

# Pull before mutating .env so an invalid/missing tag never corrupts /opt/formflow/.env
PREV_ENV_TAG="${CURRENT_TAG}"
sed -i "s|^IMAGE_TAG=.*|IMAGE_TAG=${TARGET_TAG}|" "${ENV_FILE}"
chmod 600 "${ENV_FILE}"

if ! docker compose pull frontend backend; then
  echo "ERROR: Failed to pull ${TARGET_TAG}. Restoring IMAGE_TAG=${PREV_ENV_TAG} in .env." >&2
  sed -i "s|^IMAGE_TAG=.*|IMAGE_TAG=${PREV_ENV_TAG}|" "${ENV_FILE}"
  exit 1
fi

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
