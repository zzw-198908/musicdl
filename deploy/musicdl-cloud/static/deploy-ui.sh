#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${1:-/opt/musicdl-cloud}"
STAMP="$(date +%Y%m%d-%H%M%S)"

if [[ ! -f "$APP_DIR/docker-compose.yml" ]]; then
  echo "musicdl-cloud project not found at $APP_DIR" >&2
  exit 1
fi

backup_dir="/opt/musicdl-cloud/static.backup-$STAMP"
cp -a "$APP_DIR/static" "$backup_dir"
install -m 0644 "$SCRIPT_DIR/index.html" "$APP_DIR/static/index.html"
install -m 0644 "$SCRIPT_DIR/style.css" "$APP_DIR/static/style.css"
install -m 0644 "$SCRIPT_DIR/app.js" "$APP_DIR/static/app.js"

if [[ -f "$SCRIPT_DIR/auth_extension.py" ]]; then
  install -m 0644 "$SCRIPT_DIR/auth_extension.py" "$APP_DIR/auth_extension.py"
  install -m 0644 "$SCRIPT_DIR/auth_extension.py" "$APP_DIR/app/auth_extension.py"
  if ! grep -q 'install_auth(app)' "$APP_DIR/app/main.py"; then
    printf '\nfrom auth_extension import install_auth\ninstall_auth(app)\n' >> "$APP_DIR/app/main.py"
  fi
fi

cd "$APP_DIR"
docker compose up -d --build

echo "UI updated. Previous static files: $backup_dir"
for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:8765/api/health >/dev/null 2>&1; then
    echo "Health check passed: http://139.196.167.38:8765/"
    exit 0
  fi
  sleep 2
done

echo "Service did not become healthy; check: docker compose logs -f --tail=200" >&2
exit 1
