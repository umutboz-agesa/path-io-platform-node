#!/usr/bin/env bash

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOCKER="/usr/local/bin/docker"

echo ""
echo "🛑  Platform durduruluyor…"

# Kill ALL ts-node-dev / concurrently backend instances — SIGKILL to ensure cleanup
pkill -9 -f "ts-node-dev.*src/index.ts" 2>/dev/null
pkill -9 -f "concurrently.*ts-node-dev" 2>/dev/null
pkill -9 -f "node.*vite.*5173" 2>/dev/null
pkill -9 -f "wrap.js src/index.ts" 2>/dev/null
sleep 1

# Fallback: kill by port for anything still holding the ports
#
# :8080 artık Java admin servisinin portu (path-io-backend-java). Bu script yalnız
# Node platformunu durdurmalı — Java süreçleri ATLANIR. Aksi halde Node'u her
# yeniden başlatışta Java admin de sessizce ölür.
for PORT in 3000 3001 5173 8080; do
  PIDS=$(lsof -ti:$PORT 2>/dev/null)
  for PID in $PIDS; do
    CMD=$(ps -p "$PID" -o comm= 2>/dev/null)
    case "$CMD" in
      *java*)
        echo "   ⏭  :$PORT Java süreci ($PID) — atlandı"
        continue
        ;;
    esac
    kill -9 "$PID" 2>/dev/null && echo "   ✓ :$PORT kapatıldı"
  done
done

# Docker servisleri durdur
echo "   Docker servisleri durduruluyor…"
$DOCKER compose -f "$ROOT/backend/docker-compose.yml" stop
echo "   ✓ PostgreSQL + Redis durduruldu"
echo ""
echo "   Tamamen silmek için:  docker compose -f backend/docker-compose.yml down -v"
echo ""
