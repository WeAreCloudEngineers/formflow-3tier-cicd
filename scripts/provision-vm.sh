#!/usr/bin/env bash
set -euo pipefail

# FormFlow Linux VM Provisioning Script (Azure CLI)
# Provisions 1 Ubuntu 22.04 LTS VM with NSG allowing Port 80 (HTTP) and Port 22 (SSH) ONLY.
# Port 5432 (PostgreSQL) is never exposed to the public internet.

RESOURCE_GROUP="${AZURE_RESOURCE_GROUP:-rg-formflow-prod}"
LOCATION="${AZURE_LOCATION:-canadaeast}"
VM_NAME="${VM_NAME:-vm-formflow-prod}"
VM_SIZE="${VM_SIZE:-Standard_B2als_v2}"
ADMIN_USER="${VM_ADMIN_USER:-formflow_user}"
SSH_PUB_KEY="${SSH_PUBLIC_KEY_PATH:-$HOME/.ssh/id_ed25519.pub}"

if [[ ! -f "${SSH_PUB_KEY}" ]]; then
  echo "ERROR: SSH public key not found at ${SSH_PUB_KEY}." >&2
  echo "Generate one first: ssh-keygen -t ed25519 -f ~/.ssh/id_ed25519 -N \"\"" >&2
  exit 1
fi

echo "==> Creating Resource Group: ${RESOURCE_GROUP} (${LOCATION})"
az group create --name "${RESOURCE_GROUP}" --location "${LOCATION}" --output table

echo "==> Creating Linux VM: ${VM_NAME} (${VM_SIZE})"
az vm create \
  --resource-group "${RESOURCE_GROUP}" \
  --name "${VM_NAME}" \
  --image Ubuntu2204 \
  --size "${VM_SIZE}" \
  --admin-username "${ADMIN_USER}" \
  --ssh-key-values "${SSH_PUB_KEY}" \
  --public-ip-sku Standard \
  --output table

echo "==> Opening ONLY Port 80 (HTTP) on NSG (Port 22 is open for SSH; Port 5432 remains closed)"
az vm open-port \
  --resource-group "${RESOURCE_GROUP}" \
  --name "${VM_NAME}" \
  --port 80 \
  --priority 1010 \
  --output table

PUBLIC_IP="$(az vm show -d -g "${RESOURCE_GROUP}" -n "${VM_NAME}" --query publicIps -o tsv)"
echo ""
echo "============================================================"
echo "FormFlow VM Provisioned!"
echo "Public IP : ${PUBLIC_IP}"
echo "SSH       : ssh ${ADMIN_USER}@${PUBLIC_IP}"
echo "App URL   : http://${PUBLIC_IP} (Port 80 ONLY)"
echo "Next Step : Run scripts/setup-docker-vm.sh on the VM."
echo "============================================================"
