#!/usr/bin/env bash
set -e

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOCKER="/usr/local/bin/docker"
NODE="/opt/homebrew/bin/node"
NPM="/opt/homebrew/bin/npm"

echo ""
echo "🚀  Actionable Insight Platform — başlatılıyor"
echo "─────────────────────────────────────────────"

# Önceki process'leri temizle (zombie birikmesini önler)
bash "$ROOT/stop.sh" 2>/dev/null || true

# ── 1. Docker ─────────────────────────────────────────────────────────────────
echo ""
echo "▶ [1/4] Docker servisleri başlatılıyor…"
$DOCKER compose -f "$ROOT/backend/docker-compose.yml" up -d

echo "   PostgreSQL sağlık kontrolü bekleniyor…"
for i in $(seq 1 20); do
  STATUS=$($DOCKER inspect --format='{{.State.Health.Status}}' insight_postgres 2>/dev/null || echo "missing")
  if [ "$STATUS" = "healthy" ]; then
    echo "   ✓ PostgreSQL hazır"
    break
  fi
  if [ "$i" -eq 20 ]; then
    echo "   ✗ PostgreSQL 60sn içinde sağlıklı olmadı, çıkılıyor."
    exit 1
  fi
  sleep 3
done

echo "   Redis sağlık kontrolü bekleniyor…"
for i in $(seq 1 10); do
  STATUS=$($DOCKER inspect --format='{{.State.Health.Status}}' insight_redis 2>/dev/null || echo "missing")
  if [ "$STATUS" = "healthy" ]; then
    echo "   ✓ Redis hazır"
    break
  fi
  sleep 2
done

# ── 2. Migration ──────────────────────────────────────────────────────────────
echo ""
echo "▶ [2/4] Migration çalıştırılıyor…"
cd "$ROOT/backend"
$NODE node_modules/.bin/ts-node src/db/postgres/migrate.ts
echo "   ✓ Migration tamamlandı"

# ── 3. Backend + Web — paralel ────────────────────────────────────────────────
echo ""
echo "▶ [3/4] Backend (HTTP :3000 · WS :3001) başlatılıyor…"
echo "▶ [4/4] Web portal (:5173) başlatılıyor…"
echo ""
echo "  HTTP API  → http://localhost:3000"
echo "  WS        → ws://localhost:3001"
echo "  Portal    → http://localhost:5173"
echo "  Swagger   → npx redoc-cli serve backend/docs/openapi.yaml --port 8080"
echo ""
echo "  Durdurmak için:  Ctrl+C  veya  bash stop.sh"
echo "─────────────────────────────────────────────"
echo ""

cd "$ROOT"
$NODE node_modules/.bin/concurrently \
  --names "API,WEB" \
  --prefix-colors "green,magenta" \
  --kill-others-on-fail \
  "cd backend && $NODE node_modules/.bin/ts-node-dev --respawn --transpile-only src/index.ts" \
  "cd web && $NODE node_modules/.bin/vite --port 5173"
