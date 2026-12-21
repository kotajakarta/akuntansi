#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

FRONTEND_PORT="${FRONTEND_PORT:-3067}"
BACKEND_PORT="${BACKEND_PORT:-3068}"

if [[ ! -f "$ROOT_DIR/.env" ]]; then
  echo "Error: file .env tidak ditemukan di $ROOT_DIR"
  echo "Salin dulu dari contoh: cp .env.example .env lalu lengkapi DATABASE_URL, JWT_ACCESS_SECRET, dan SEED_ADMIN_PASSWORD."
  exit 1
fi

if [[ ! -d "$ROOT_DIR/node_modules" ]]; then
  echo "node_modules belum ada. Menjalankan npm install..."
  npm install
fi

check_port() {
  local port="$1"
  if command -v ss >/dev/null 2>&1 && ss -ltn "( sport = :$port )" 2>/dev/null | grep -q ":$port "; then
    echo "Peringatan: port $port sudah dipakai proses lain."
    exit 1
  fi
}

check_port "$FRONTEND_PORT"
check_port "$BACKEND_PORT"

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
echo "  - Aplikasi Web : http://localhost:${FRONTEND_PORT}"
echo "  - API (Proxy)  : http://localhost:${FRONTEND_PORT}/api/v1"
echo "  - Swagger Docs : http://localhost:${FRONTEND_PORT}/api/docs"
echo "  - Backend API  : http://127.0.0.1:${BACKEND_PORT}"
echo " Tekan Ctrl+C untuk menghentikan keduanya."
echo "========================================================"

setsid env \
  PORT="$BACKEND_PORT" \
  CORS_ORIGINS="http://localhost:${FRONTEND_PORT},http://127.0.0.1:${FRONTEND_PORT}" \
  npm run start:dev -w backend &
BACKEND_PID=$!

setsid env \
  FRONTEND_PORT="$FRONTEND_PORT" \
  VITE_PROXY_TARGET="http://127.0.0.1:${BACKEND_PORT}" \
  npm run dev -w frontend -- --port "$FRONTEND_PORT" --strictPort &
FRONTEND_PID=$!

wait "$BACKEND_PID" "$FRONTEND_PID"
