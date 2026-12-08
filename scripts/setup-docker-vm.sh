#!/usr/bin/env bash
set -euo pipefail

# FormFlow Linux VM Bootstrap Script (Run once on Ubuntu 22.04 LTS VM)
# Installs Docker Engine + Docker Compose plugin, configures UFW (Ports 22 & 80 only),
# and prepares /opt/formflow for GitHub Actions SSH deployments.

APP_DIR="${FORMFLOW_DIR:-/opt/formflow}"
DEPLOY_USER="${USER}"

echo "==> Installing Docker Engine & Docker Compose plugin..."
sudo apt-get update -y
sudo apt-get install -y ca-certificates curl gnupg lsb-release ufw

sudo install -m 0755 -d /etc/apt/keyrings
if [[ ! -f /etc/apt/keyrings/docker.gpg ]]; then
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  sudo chmod a+r /etc/apt/keyrings/docker.gpg
fi

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update -y
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker "${DEPLOY_USER}"

echo "==> Configuring UFW firewall (Port 22 SSH + Port 80 HTTP ONLY)..."
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw --force enable
sudo ufw status verbose

echo "==> Preparing deployment directory: ${APP_DIR}"
sudo mkdir -p "${APP_DIR}/scripts"
sudo chown -R "${DEPLOY_USER}:${DEPLOY_USER}" "${APP_DIR}"

echo ""
echo "============================================================"
echo "VM Bootstrap Complete!"
echo "1. Log out and back in (or run 'newgrp docker') so Docker group applies."
echo "2. Create ${APP_DIR}/.env from .env.example with real runtime secrets."
echo "3. Lock permissions: chmod 600 ${APP_DIR}/.env"
echo "============================================================"
