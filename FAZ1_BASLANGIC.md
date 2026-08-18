# Faz 1 — Backend Temel: Adım Adım Başlangıç Rehberi

Bu dosyayı VS Code'da Claude Code ile açık tutarak ilerle.
Her adımı tamamladıkça işaretle.

---

## Adım 0 — Proje iskeletini oluştur

```bash
mkdir mobile-insight-platform && cd mobile-insight-platform
mkdir backend && cd backend
npm init -y
```

### Bağımlılıkları kur

```bash
# Runtime
npm install fastify @fastify/cors @fastify/helmet @fastify/jwt
npm install drizzle-orm pg
npm install ioredis
npm install zod
npm install pino pino-pretty
npm install @msgpack/msgpack
npm install crypto uuid

# Dev
npm install -D typescript ts-node-dev @types/node @types/pg
npm install -D drizzle-kit
npm install -D vitest @vitest/coverage-v8
npm install -D dotenv
```

### tsconfig.json

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "CommonJS",
    "lib": ["ES2022"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

### package.json scripts ekle

```json
{
  "scripts": {
    "dev": "ts-node-dev --respawn --transpile-only src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "ts-node src/db/postgres/migrate.ts",
    "db:studio": "drizzle-kit studio",
    "test": "vitest run",
    "test:watch": "vitest"
  }
}
```

---

## Adım 1 — Docker Compose (PostgreSQL + TimescaleDB + Redis)

`docker-compose.yml` dosyasını oluştur:

```yaml
version: '3.9'

services:
  postgres:
    image: timescale/timescaledb:latest-pg15
    container_name: insight_postgres
    environment:
      POSTGRES_USER: insight
      POSTGRES_PASSWORD: password
      POSTGRES_DB: insight_platform
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data
      - ./src/db/postgres/init.sql:/docker-entrypoint-initdb.d/init.sql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U insight"]
      interval: 5s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    container_name: insight_redis
    ports:
      - "6379:6379"
    command: redis-server --appendonly yes
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 5

volumes:
  postgres_data:
  redis_data:
```

`src/db/postgres/init.sql` — TimescaleDB extension'ı aktif et:

```sql
CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
```

```bash
docker-compose up -d
```

---

## Adım 2 — Environment & Logger

`.env` dosyası (`.env.example`'dan kopyala):

```env
PORT=3000
NODE_ENV=development
DATABASE_URL=postgresql://insight:password@localhost:5432/insight_platform
TIMESCALE_URL=postgresql://insight:password@localhost:5432/insight_platform
REDIS_URL=redis://localhost:6379
JWT_SECRET=super-secret-dev-key-change-in-prod
JWT_EXPIRES_IN=24h
WS_PORT=3001
```

`src/shared/logger.ts`:
```typescript
import pino from 'pino'

export const logger = pino({
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  transport: process.env.NODE_ENV !== 'production'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined,
})
```

---

## Adım 3 — DB Şeması (Drizzle ORM)

Claude Code'a şunu söyle:

> "src/db/postgres/schema.ts dosyasını oluştur. Drizzle ORM kullanarak şu tabloları tanımla:
> apps (id uuid pk, name text, api_key text unique, bundle_id text nullable, platforms text[] , config jsonb default {}, is_active boolean default true, created_at timestamptz, updated_at timestamptz),
> screens (id uuid pk, app_id uuid fk apps, name text, parent_id uuid fk screens nullable, display_name text, metadata jsonb, created_at timestamptz),
> devices (id uuid pk, app_id uuid fk apps, device_id text, platform text, os_version text, app_version text, model text, last_seen timestamptz, metadata jsonb, UNIQUE app_id+device_id),
> funnels (id uuid pk, app_id uuid fk apps, name text, steps jsonb, is_active boolean default true, created_at timestamptz, updated_at timestamptz),
> insights (id uuid pk, app_id uuid fk apps, funnel_id uuid fk funnels nullable, title text, body text, action jsonb, target jsonb, status text default draft, created_at timestamptz, sent_at timestamptz nullable)"

---

## Adım 4 — DB Bağlantıları

Claude Code'a:

> "src/db/postgres/client.ts — drizzle + node-postgres pool ile bağlantıyı kur. DATABASE_URL env'den al. Pool: max 10 bağlantı. src/db/redis/client.ts — ioredis singleton, REDIS_URL env'den al, connect/disconnect metodları. src/db/postgres/migrate.ts — drizzle-kit migrate runner script."

`drizzle.config.ts`:
```typescript
import type { Config } from 'drizzle-kit'
import * as dotenv from 'dotenv'
dotenv.config()

export default {
  schema: './src/db/postgres/schema.ts',
  out: './src/db/postgres/migrations',
  driver: 'pg',
  dbCredentials: {
    connectionString: process.env.DATABASE_URL!,
  },
} satisfies Config
```

```bash
npm run db:generate    # migration SQL üret
npm run db:migrate     # uygula
```

---

## Adım 5 — Shared Types & Errors

Claude Code'a:

> "src/shared/errors.ts — AppError class yaz: code (string), message, statusCode, details? alanları olsun. Yaygın hatalar için static factory metodları: notFound, badRequest, unauthorized, forbidden, conflict, internal."

> "src/shared/types/ws.protocol.ts — WebSocket mesaj tiplerini tanımla: SdkInitMessage, ScreenEventMessage, InsightPushMessage, ConfigUpdateMessage, LiveEventMessage. Her biri type discriminator içersin."

---

## Adım 6 — Fastify Server & Routes

Claude Code'a:

> "src/api/server.ts — Fastify instance oluştur, @fastify/cors, @fastify/helmet, @fastify/jwt plugin'lerini register et. /api prefix'i altında route'ları ekle. Global error handler ekle: AppError'ları düzgün HTTP yanıtına çevir, beklenmedik hataları 500 döndür, her zaman { error: { code, message, details? } } formatında yanıt ver."

> "src/api/routes/apps.ts — Şu endpoint'leri implement et, her birinde Zod validation kullan:
> POST /api/apps — yeni app oluştur, api_key olarak crypto.randomBytes(32).toString('hex') üret
> GET /api/apps — sayfalı liste (query: page=1, limit=20, search?)
> GET /api/apps/:id — tek app detayı, bulunamazsa 404
> PATCH /api/apps/:id — name, config, platforms güncellenebilir
> DELETE /api/apps/:id — soft delete (is_active=false)
> GET /api/apps/:id/sdk-config — SDK'nın çekeceği config: { api_key, config, screens[] }"

---

## Adım 7 — Entry Point

`src/index.ts`:
```typescript
import 'dotenv/config'
import { buildServer } from './api/server'
import { logger } from './shared/logger'
import { db } from './db/postgres/client'
import { redis } from './db/redis/client'

async function main() {
  const server = await buildServer()

  try {
    await server.listen({
      port: Number(process.env.PORT) || 3000,
      host: '0.0.0.0',
    })
    logger.info(`Server running on port ${process.env.PORT || 3000}`)
  } catch (err) {
    logger.error(err)
    process.exit(1)
  }

  // Graceful shutdown
  const shutdown = async () => {
    await server.close()
    await db.$client.end()   // pg pool kapat
    await redis.quit()
    process.exit(0)
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main()
```

---

## Adım 8 — Test

Claude Code'a:

> "src/api/routes/apps.test.ts — vitest kullanarak apps route'larını test et. Fastify instance'ını inject() ile test et, gerçek DB yerine mock kullan. Test case'ler: POST /api/apps başarılı oluşturma, GET /api/apps sayfalı liste, GET /api/apps/:id bulunan ve bulunamayan, PATCH /api/apps/:id güncelleme, DELETE /api/apps/:id soft delete."

---

## Faz 1 Kontrol Listesi

Tamamlandığında test et:

```bash
# Docker servisler çalışıyor mu?
docker-compose ps

# Migration çalıştı mı?
npm run db:migrate

# Server ayağa kalkıyor mu?
npm run dev

# Manuel test
curl -X POST http://localhost:3000/api/apps \
  -H "Content-Type: application/json" \
  -d '{"name": "My App", "platforms": ["ios", "android"]}'

curl http://localhost:3000/api/apps
```

Faz 1 tamamlandığında Faz 2'ye (WebSocket Gateway) geç.
