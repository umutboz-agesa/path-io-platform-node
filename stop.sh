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
for PORT in 3000 3001 5173 8080; do
  PIDS=$(lsof -ti:$PORT 2>/dev/null)
  if [ -n "$PIDS" ]; then
    kill -9 $PIDS 2>/dev/null && echo "   ✓ :$PORT kapatıldı"
  fi
done

# Docker servisleri durdur
echo "   Docker servisleri durduruluyor…"
$DOCKER compose -f "$ROOT/backend/docker-compose.yml" stop
echo "   ✓ PostgreSQL + Redis durduruldu"
echo ""
echo "   Tamamen silmek için:  docker compose -f backend/docker-compose.yml down -v"
echo ""
