#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

FRONTEND_PORT="${FRONTEND_PORT:-3067}"
BACKEND_PORT="${BACKEND_PORT:-3068}"

USE_TAILSCALE=false

usage() {
  echo "Pemakaian: ./dev.sh [--tailscale]"
  echo "  --tailscale   Frontend listen di IP Tailscale agar bisa diakses perangkat lain di tailnet"
}

for arg in "$@"; do
  case "$arg" in
    --tailscale) USE_TAILSCALE=true ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Error: opsi tidak dikenal: $arg"; usage; exit 1 ;;
  esac
done

FRONTEND_HOST="localhost"
TS_IP=""
TS_DNS=""
CORS_LIST="http://localhost:${FRONTEND_PORT},http://127.0.0.1:${FRONTEND_PORT}"
ALLOWED_HOSTS=""

if [[ "$USE_TAILSCALE" == true ]]; then
  if ! command -v tailscale >/dev/null 2>&1; then
    echo "Error: perintah 'tailscale' tidak ditemukan. Install Tailscale dulu."
    exit 1
  fi
  TS_IP="$(tailscale ip -4 2>/dev/null | head -n1 || true)"
  if [[ -z "$TS_IP" ]]; then
    echo "Error: IP Tailscale tidak tersedia. Pastikan sudah login dan aktif: sudo tailscale up"
    exit 1
  fi
  # Nama MagicDNS (mis. host.tailnet.ts.net), tanpa titik di akhir; boleh kosong jika MagicDNS mati.
  TS_DNS="$(tailscale status --self --json 2>/dev/null \
    | sed -n 's/.*"DNSName": *"\([^"]*\)".*/\1/p' | head -n1 | sed 's/\.$//' || true)"
  FRONTEND_HOST="$TS_IP"
  CORS_LIST="${CORS_LIST},http://${TS_IP}:${FRONTEND_PORT}"
  if [[ -n "$TS_DNS" ]]; then
    CORS_LIST="${CORS_LIST},http://${TS_DNS}:${FRONTEND_PORT}"
    ALLOWED_HOSTS="$TS_DNS"
  fi
fi

if [[ ! -f "$ROOT_DIR/.env" ]]; then
  echo "Error: file .env tidak ditemukan di $ROOT_DIR"
  echo "Salin dulu dari contoh: cp .env.example .env lalu lengkapi DATABASE_URL, JWT_ACCESS_SECRET, dan SEED_ADMIN_PASSWORD."
  exit 1
fi

if [[ ! -d "$ROOT_DIR/node_modules" ]]; then
  echo "node_modules belum ada. Menjalankan npm install..."
  npm install
fi

# PID proses yang sedang LISTEN di port TCP tertentu (satu per baris).
port_pids() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -t -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | sort -u
  elif command -v ss >/dev/null 2>&1; then
    ss -ltnpH "( sport = :$port )" 2>/dev/null | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u
  fi
}

# Hentikan proses yang memakai port (beserta process group-nya, mis. npm/nest --watch/vite),
# tunggu sampai port lepas; jika masih bertahan setelah 5 detik, paksa dengan SIGKILL.
free_port() {
  local port="$1"
  local pids pid pgid own_pgid
  pids="$(port_pids "$port")"
  [[ -z "$pids" ]] && return 0

  own_pgid="$(ps -o pgid= -p $$ | tr -d ' ')"
  echo "Port $port dipakai proses berikut, dihentikan dulu:"
  for pid in $pids; do
    ps -o pid=,user=,args= -p "$pid" 2>/dev/null | cut -c1-120 | sed 's/^/    /'
    pgid="$(ps -o pgid= -p "$pid" 2>/dev/null | tr -d ' ')"
    if [[ -n "$pgid" && "$pgid" != "$own_pgid" && "$pgid" != "1" ]]; then
      kill -TERM -- "-$pgid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    else
      kill -TERM "$pid" 2>/dev/null || true
    fi
  done

  local i
  for i in {1..10}; do
    [[ -z "$(port_pids "$port")" ]] && return 0
    sleep 0.5
  done

  pids="$(port_pids "$port")"
  if [[ -n "$pids" ]]; then
    echo "  Port $port belum lepas, memaksa berhenti (SIGKILL)..."
    # shellcheck disable=SC2086
    kill -KILL $pids 2>/dev/null || true
    sleep 1
  fi
  if [[ -n "$(port_pids "$port")" ]]; then
    echo "Error: port $port masih dipakai dan tidak bisa dibebaskan (mungkin milik user lain; coba dengan sudo)."
    exit 1
  fi
}

free_port "$FRONTEND_PORT"
free_port "$BACKEND_PORT"

BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  local exit_code=$?
  trap - INT TERM EXIT
  echo ""
  echo "Menghentikan server lokal..."
  if [[ -n "$FRONTEND_PID" ]] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill -- -"$FRONTEND_PID" 2>/dev/null || kill "$FRONTEND_PID" 2>/dev/null || true
  fi
  if [[ -n "$BACKEND_PID" ]] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill -- -"$BACKEND_PID" 2>/dev/null || kill "$BACKEND_PID" 2>/dev/null || true
  fi
  wait 2>/dev/null || true
  exit "$exit_code"
}

trap cleanup INT TERM EXIT

echo "========================================================"
echo " Mini-ERP Local Dev Server"
echo "  - Aplikasi Web : http://${FRONTEND_HOST}:${FRONTEND_PORT}"
if [[ -n "$TS_DNS" ]]; then
  echo "  - MagicDNS     : http://${TS_DNS}:${FRONTEND_PORT}"
fi
echo "  - API (Proxy)  : http://${FRONTEND_HOST}:${FRONTEND_PORT}/api/v1"
echo "  - Swagger Docs : http://${FRONTEND_HOST}:${FRONTEND_PORT}/api/docs"
echo "  - Backend API  : http://127.0.0.1:${BACKEND_PORT}"
echo " Tekan Ctrl+C untuk menghentikan keduanya."
echo "========================================================"

setsid env \
  PORT="$BACKEND_PORT" \
  CORS_ORIGINS="$CORS_LIST" \
  npm run start:dev -w backend &
BACKEND_PID=$!

setsid env \
  FRONTEND_PORT="$FRONTEND_PORT" \
  VITE_PROXY_TARGET="http://127.0.0.1:${BACKEND_PORT}" \
  VITE_ALLOWED_HOSTS="$ALLOWED_HOSTS" \
  npm run dev -w frontend -- --host "$FRONTEND_HOST" --port "$FRONTEND_PORT" --strictPort &
FRONTEND_PID=$!

# Jika salah satu server berhenti (mis. gagal start), hentikan juga yang lain lewat trap cleanup.
set +e
wait -n "$BACKEND_PID" "$FRONTEND_PID"
STATUS=$?
set -e
echo "Salah satu server berhenti (exit $STATUS)."
exit "$STATUS"
