# Mobile Insight Platform — REST API Referansı

**Base URL:** `http://localhost:3000`  
**Content-Type:** `application/json`  
**API Version:** v1 (Faz 1–2)

---

## Genel Hata Formatı

Tüm hata yanıtları aşağıdaki formatı kullanır:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "App not found",
    "details": null
  }
}
```

| `code` | HTTP | Açıklama |
|--------|------|----------|
| `NOT_FOUND` | 404 | Kaynak bulunamadı |
| `BAD_REQUEST` | 400 | Geçersiz istek parametresi |
| `VALIDATION_ERROR` | 400 | Zod şema doğrulama hatası |
| `UNAUTHORIZED` | 401 | Geçersiz kimlik bilgisi |
| `FORBIDDEN` | 403 | Yetki yok |
| `CONFLICT` | 409 | Kaynak zaten mevcut |
| `INTERNAL_ERROR` | 500 | Sunucu hatası |

---

## Apps

### POST /api/apps

Yeni uygulama oluşturur. Otomatik olarak 64 karakterlik hex `api_key` üretir.

**Request Body**

| Alan | Tip | Zorunlu | Açıklama |
|------|-----|---------|----------|
| `name` | string (1–100) | ✅ | Uygulama adı |
| `platforms` | `("ios"\|"android")[]` | ✅ | En az 1 platform |
| `bundleId` | string | ❌ | iOS bundle ID veya Android package name |
| `config` | object | ❌ | SDK'ya gönderilecek yapılandırma |

**Örnek İstek**

```bash
curl -X POST http://localhost:3000/api/apps \
  -H "Content-Type: application/json" \
  -d '{
    "name": "My App",
    "platforms": ["ios", "android"],
    "bundleId": "com.example.myapp",
    "config": {
      "flush_interval_ms": 3000,
      "batch_size": 20
    }
  }'
```

**Başarılı Yanıt — 201 Created**

```json
{
  "id": "737fb2df-6812-468d-9f70-ca1e70fed76f",
  "name": "My App",
  "apiKey": "173c3d5aa31946390d93880a409e024608cadf1f413a59cdb14d04bb3b20617f",
  "bundleId": "com.example.myapp",
  "platforms": ["ios", "android"],
  "config": {
    "flush_interval_ms": 3000,
    "batch_size": 20
  },
  "isActive": true,
  "createdAt": "2026-04-22T11:46:28.822Z",
  "updatedAt": "2026-04-22T11:46:28.822Z"
}
```

**Hata Yanıtları**

```json
// 400 — Eksik alan
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed",
    "details": [
      { "path": ["name"], "message": "String must contain at least 1 character(s)" },
      { "path": ["platforms"], "message": "Array must contain at least 1 element(s)" }
    ]
  }
}
```

---

### GET /api/apps

Aktif uygulamaları sayfalı listeler.

**Query Parametreleri**

| Parametre | Tip | Varsayılan | Açıklama |
|-----------|-----|-----------|----------|
| `page` | integer ≥ 1 | 1 | Sayfa numarası |
| `limit` | integer 1–100 | 20 | Sayfa başına kayıt |
| `search` | string | — | İsme göre arama (case-insensitive) |

**Örnek İstek**

```bash
# Tüm uygulamalar
curl http://localhost:3000/api/apps

# Arama + sayfalama
curl "http://localhost:3000/api/apps?page=1&limit=10&search=my"
```

**Başarılı Yanıt — 200 OK**

```json
{
  "data": [
    {
      "id": "737fb2df-6812-468d-9f70-ca1e70fed76f",
      "name": "My App",
      "apiKey": "173c3d5a...",
      "bundleId": "com.example.myapp",
      "platforms": ["ios", "android"],
      "config": {},
      "isActive": true,
      "createdAt": "2026-04-22T11:46:28.822Z",
      "updatedAt": "2026-04-22T11:46:28.822Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 1
  }
}
```

---

### GET /api/apps/:id

Tekil uygulama detayını döner.

**Path Parametresi**

| Parametre | Tip | Açıklama |
|-----------|-----|----------|
| `id` | UUID | Uygulama ID |

**Örnek İstek**

```bash
curl http://localhost:3000/api/apps/737fb2df-6812-468d-9f70-ca1e70fed76f
```

**Başarılı Yanıt — 200 OK**

```json
{
  "id": "737fb2df-6812-468d-9f70-ca1e70fed76f",
  "name": "My App",
  "apiKey": "173c3d5a...",
  "bundleId": "com.example.myapp",
  "platforms": ["ios", "android"],
  "config": {},
  "isActive": true,
  "createdAt": "2026-04-22T11:46:28.822Z",
  "updatedAt": "2026-04-22T11:46:28.822Z"
}
```

**Hata Yanıtları**

```json
// 404
{ "error": { "code": "NOT_FOUND", "message": "App not found" } }
```

---

### PATCH /api/apps/:id

Uygulamayı günceller. Sadece gönderilen alanlar güncellenir.

**Path Parametresi**

| Parametre | Tip | Açıklama |
|-----------|-----|----------|
| `id` | UUID | Uygulama ID |

**Request Body** (tüm alanlar opsiyonel)

| Alan | Tip | Açıklama |
|------|-----|----------|
| `name` | string (1–100) | Yeni isim |
| `platforms` | `("ios"\|"android")[]` | Platform listesi |
| `config` | object | SDK yapılandırması |

**Örnek İstek**

```bash
curl -X PATCH http://localhost:3000/api/apps/737fb2df-6812-468d-9f70-ca1e70fed76f \
  -H "Content-Type: application/json" \
  -d '{
    "name": "My App v2",
    "config": {
      "flush_interval_ms": 5000,
      "batch_size": 50,
      "theme": "dark"
    }
  }'
```

**Başarılı Yanıt — 200 OK**

```json
{
  "id": "737fb2df-6812-468d-9f70-ca1e70fed76f",
  "name": "My App v2",
  "apiKey": "173c3d5a...",
  "platforms": ["ios", "android"],
  "config": {
    "flush_interval_ms": 5000,
    "batch_size": 50,
    "theme": "dark"
  },
  "isActive": true,
  "createdAt": "2026-04-22T11:46:28.822Z",
  "updatedAt": "2026-04-22T12:00:00.000Z"
}
```

---

### DELETE /api/apps/:id

Uygulamayı soft-delete yapar (`isActive: false`). Veriler silinmez.

**Path Parametresi**

| Parametre | Tip | Açıklama |
|-----------|-----|----------|
| `id` | UUID | Uygulama ID |

**Örnek İstek**

```bash
curl -X DELETE http://localhost:3000/api/apps/737fb2df-6812-468d-9f70-ca1e70fed76f
```

**Başarılı Yanıt — 204 No Content**

_(Body yok)_

---

### GET /api/apps/:id/sdk-config

SDK'nın uygulama başlangıcında çektiği yapılandırma endpoint'i. `api_key`, `config` ve tanımlı ekran listesini döner.

**Path Parametresi**

| Parametre | Tip | Açıklama |
|-----------|-----|----------|
| `id` | UUID | Uygulama ID |

**Örnek İstek**

```bash
curl http://localhost:3000/api/apps/737fb2df-6812-468d-9f70-ca1e70fed76f/sdk-config
```

**Başarılı Yanıt — 200 OK**

```json
{
  "api_key": "173c3d5aa31946390d93880a409e024608cadf1f413a59cdb14d04bb3b20617f",
  "config": {
    "flush_interval_ms": 3000,
    "batch_size": 20
  },
  "screens": [
    {
      "id": "a1b2c3d4-...",
      "appId": "737fb2df-...",
      "parentId": null,
      "name": "HomeScreen",
      "displayName": "Ana Sayfa",
      "metadata": {},
      "createdAt": "2026-04-22T10:00:00.000Z"
    }
  ]
}
```

> **Not:** Bu endpoint ileride `X-API-Key` header ile korunacak (Faz 6).

---

## Tam cURL Örnek Akışı

```bash
BASE="http://localhost:3000"

# 1. Uygulama oluştur
APP=$(curl -s -X POST $BASE/api/apps \
  -H "Content-Type: application/json" \
  -d '{"name":"Demo App","platforms":["ios","android"]}')

APP_ID=$(echo $APP | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
API_KEY=$(echo $APP | python3 -c "import sys,json; print(json.load(sys.stdin)['apiKey'])")

echo "App ID: $APP_ID"
echo "API Key: $API_KEY"

# 2. Listeye bak
curl -s $BASE/api/apps | python3 -m json.tool

# 3. Detayını al
curl -s $BASE/api/apps/$APP_ID | python3 -m json.tool

# 4. Güncelle
curl -s -X PATCH $BASE/api/apps/$APP_ID \
  -H "Content-Type: application/json" \
  -d '{"config":{"flush_interval_ms":5000}}' | python3 -m json.tool

# 5. SDK config al
curl -s $BASE/api/apps/$APP_ID/sdk-config | python3 -m json.tool

# 6. Sil (soft-delete)
curl -s -o /dev/null -w "%{http_code}" -X DELETE $BASE/api/apps/$APP_ID
# → 204
```
