#!/usr/bin/env bash
set -euo pipefail

# BillMint — One-shot Oracle Cloud Always Free (Ubuntu 22.04/24.04) bootstrap script
# Usage on the VPS:
#   curl -fsSL https://raw.githubusercontent.com/Sarthak702-droid/BillMint/master/my-invoice-app/deploy/bootstrap-oracle.sh -o bootstrap-oracle.sh
#   chmod +x bootstrap-oracle.sh && ./bootstrap-oracle.sh

REPO_URL="${REPO_URL:-https://github.com/Sarthak702-droid/BillMint.git}"
APP_DIR="${APP_DIR:-$HOME/BillMint}"
WORK_DIR="$APP_DIR/my-invoice-app"

echo "==> [1/6] Checking Docker & Compose..."
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker "$USER" || true
  echo "Docker installed. If permission errors occur below, run: newgrp docker && ./bootstrap-oracle.sh"
fi

DOCKER="docker"
if ! docker info >/dev/null 2>&1; then
  DOCKER="sudo docker"
fi
$DOCKER compose version

echo "==> [2/6] Configuring Ubuntu firewall (UFW) for 22, 80, 443..."
if command -v ufw >/dev/null 2>&1; then
  sudo ufw allow 22/tcp >/dev/null || true
  sudo ufw allow 80/tcp >/dev/null || true
  sudo ufw allow 443/tcp >/dev/null || true
  sudo ufw allow 443/udp >/dev/null || true
fi
echo "REMINDER: Also allow Ingress TCP 80, TCP 443, UDP 443 in your Oracle VCN Security List."

echo "==> [3/6] Fetching BillMint repository..."
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" pull --ff-only origin master
else
  git clone --depth 1 "$REPO_URL" "$APP_DIR"
fi

cd "$WORK_DIR"

echo "==> [4/6] Validating .env.production..."
if [ ! -f .env.production ]; then
  echo "ERROR: $WORK_DIR/.env.production is missing."
  echo "Upload your filled .env.production (chmod 600) to $WORK_DIR/.env.production, then re-run this script."
  exit 1
fi
chmod 600 .env.production

if grep -q 'CHANGE_ME' .env.production; then
  echo "ERROR: .env.production still contains CHANGE_ME placeholders. Replace them before deploying."
  exit 1
fi

read_env() {
  local key="$1"
  grep -E "^${key}=" .env.production | head -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//"
}

DOMAIN="$(read_env DOMAIN)"
CRON_SECRET="$(read_env CRON_SECRET)"

if [ -z "${DOMAIN:-}" ]; then
  echo "ERROR: DOMAIN is not set in .env.production."
  exit 1
fi
if [ -z "${CRON_SECRET:-}" ]; then
  echo "ERROR: CRON_SECRET is not set in .env.production."
  exit 1
fi

echo "==> [5/6] Building and starting Docker stack for https://$DOMAIN ..."
DOMAIN="$DOMAIN" $DOCKER compose up -d --build

echo "Waiting for app healthcheck..."
for i in $(seq 1 24); do
  if $DOCKER exec billmint-app wget -qO- http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    echo "App is healthy!"
    break
  fi
  if [ "$i" -eq 24 ]; then
    echo "WARNING: Healthcheck timed out; inspect logs with: $DOCKER compose logs --tail=80"
    exit 1
  fi
  sleep 5
done

echo "Chromium binary: $($DOCKER exec billmint-app /usr/bin/chromium --version)"
echo "External health check:"
curl -fsS --max-time 10 "https://${DOMAIN}/api/health" || echo "NOTE: HTTPS check failed — confirm DNS A record & Oracle VCN ports 80/443."
echo

echo "==> [6/6] Installing daily crons (idempotent)..."
TMP_CRON="$(mktemp)"
trap 'rm -f "$TMP_CRON"' EXIT
(crontab -l 2>/dev/null || true) | grep -v '# billmint-managed' > "$TMP_CRON"
cat >> "$TMP_CRON" <<EOF
30 2 * * * curl -fsS -H "Authorization: Bearer ${CRON_SECRET}" https://${DOMAIN}/api/cron/recurring >/dev/null 2>&1 # billmint-managed
0 3 * * * curl -fsS -H "Authorization: Bearer ${CRON_SECRET}" https://${DOMAIN}/api/cron/reminders >/dev/null 2>&1 # billmint-managed
0 */12 * * * curl -fsS https://${DOMAIN}/api/payments/founding-status >/dev/null 2>&1 # billmint-managed
EOF
crontab "$TMP_CRON"

echo ""
echo "Deployment complete for https://${DOMAIN}!"
echo "Verify logs anytime with: cd $WORK_DIR && $DOCKER compose logs -f"
