#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required. LibreTV was not modified." >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "Docker Compose v2 is required (docker compose)." >&2
  exit 1
fi

if [[ ! -f .env ]]; then
  token="$(openssl rand -hex 24)"
  cat > .env <<EOF
MUSICDL_ACCESS_TOKEN=${token}
MUSICDL_MAX_DOWNLOADS=3
MUSICDL_TRACK_TTL=7200
MUSICDL_BIND_ADDR=0.0.0.0
MUSICDL_PORT=8088
EOF
  chmod 600 .env
  echo "Created $SCRIPT_DIR/.env with a random access token."
fi

mkdir -p data/downloads
port="$(sed -n 's/^MUSICDL_PORT=//p' .env | head -n1)"
port="${port:-8088}"
if command -v ss >/dev/null 2>&1 && ss -ltn | awk '{print $4}' | grep -Eq "[:.]${port}$"; then
  echo "Port ${port} is already in use. Change MUSICDL_PORT in $SCRIPT_DIR/.env." >&2
  exit 1
fi
docker compose up -d --build

echo "Waiting for the health endpoint..."
ready=0
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:${port}/api/health" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done

if [[ "$ready" != "1" ]]; then
  echo "Service did not become healthy. Inspect with: docker compose logs -f --tail=200" >&2
  exit 1
fi

token="$(sed -n 's/^MUSICDL_ACCESS_TOKEN=//p' .env | head -n1)"
server_ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
server_ip="${server_ip:-SERVER_IP}"

echo
echo "Deployment complete. LibreTV was not stopped or removed."
echo "Open once on each client (the token is then stored as a cookie):"
echo "  http://${server_ip}:${port}/?token=${token}"
echo
echo "If the port is firewalled, allow only your trusted clients or put Nginx"
echo "in front of 127.0.0.1:${port}; see nginx-musicdl.conf.example."
