#!/usr/bin/env bash
set -euo pipefail

# FormFlow Cloud Infrastructure Teardown Script (Azure CLI)
# Cleanly deletes the FormFlow Resource Group and all associated VM/IP/Disk/NSG resources.

RESOURCE_GROUP="${AZURE_RESOURCE_GROUP:-rg-formflow-prod}"

echo "==> Deleting Azure Resource Group: ${RESOURCE_GROUP}..."
az group delete --name "${RESOURCE_GROUP}" --yes --no-wait
echo "==> Teardown initiated. Verify completion with: az group show -n ${RESOURCE_GROUP}"
