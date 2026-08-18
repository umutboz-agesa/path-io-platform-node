# Mobile Insight Platform — WebSocket Protokol Referansı

**WS Server:** `ws://localhost:3001`  
**Format:** JSON (ileride MessagePack opsiyonel)  
**Faz:** 2

---

## Bağlantı Noktaları

| Path | Kullanım | Yön |
|------|----------|-----|
| `ws://localhost:3001/sdk` | iOS / Android SDK bağlantısı | SDK ↔ Server |
| `ws://localhost:3001/portal` | Web portal canlı akış | Portal ↔ Server |

---

## SDK Bağlantısı (`/sdk`)

### Bağlanma

```bash
# wscat ile
wscat -c ws://localhost:3001/sdk

# Node.js ile
const ws = new WebSocket('ws://localhost:3001/sdk')
```

---

### SDK → Server: `sdk_init`

İlk bağlantıda zorunlu olarak gönderilir. Cihazı kaydeder, bağlantıyı havuza alır ve `config_update` yanıtını tetikler.

**Şema**

```typescript
{
  type: "sdk_init"
  api_key: string          // POST /api/apps ile üretilen 64 karakter hex
  device: {
    id: string             // Cihaza özgü kalıcı UUID (istemci üretir)
    platform: "ios" | "android"
    os_version: string     // "17.4", "14"
    app_version: string    // "2.1.0"
    model: string          // "iPhone 15", "Pixel 8"
  }
}
```

**Örnek**

```json
{
  "type": "sdk_init",
  "api_key": "173c3d5aa31946390d93880a409e024608cadf1f413a59cdb14d04bb3b20617f",
  "device": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "platform": "ios",
    "os_version": "17.4",
    "app_version": "2.1.0",
    "model": "iPhone 15"
  }
}
```

**Sunucu Yanıtı** → [`config_update`](#server--sdk-config_update)

**Hata Durumu**

```json
{ "error": "Invalid api_key", "code": "UNAUTHORIZED" }
```

---

### SDK → Server: `screen_event`

Kullanıcı bir ekrana geçince gönderilir. `sdk_init` yapılmadan gelen event'ler yoksayılır.

**Şema**

```typescript
{
  type: "screen_event"
  api_key: string
  device_id: string          // sdk_init'teki device.id ile aynı
  payload: {
    screen: string           // Ekran adı: "HomeScreen", "CheckoutScreen"
    event: "screen_view" | "screen_exit" | string
    ts: number               // Unix timestamp (milisaniye, client saati)
    duration_ms?: number     // screen_exit için geçirilen süre
    props?: Record<string, unknown>   // Opsiyonel ek metadatası
  }
}
```

**Örnek — screen_view**

```json
{
  "type": "screen_event",
  "api_key": "173c3d5aa31946390d93880a409e024608cadf1f413a59cdb14d04bb3b20617f",
  "device_id": "550e8400-e29b-41d4-a716-446655440000",
  "payload": {
    "screen": "ProductDetailScreen",
    "event": "screen_view",
    "ts": 1713700000000,
    "props": {
      "product_id": "sku-123",
      "category": "electronics"
    }
  }
}
```

**Örnek — screen_exit (süre ile)**

```json
{
  "type": "screen_event",
  "api_key": "173c3d5aa31946390d93880a409e024608cadf1f413a59cdb14d04bb3b20617f",
  "device_id": "550e8400-e29b-41d4-a716-446655440000",
  "payload": {
    "screen": "ProductDetailScreen",
    "event": "screen_exit",
    "ts": 1713700045000,
    "duration_ms": 45000
  }
}
```

**Sunucu Yanıtı:** Yok (fire-and-forget). Hata varsa:

```json
{ "error": "Internal error", "code": "INTERNAL" }
```

---

### Server → SDK: `config_update`

`sdk_init` başarıyla tamamlanınca otomatik gönderilir. Uygulamanın yapılandırmasını içerir.

**Şema**

```typescript
{
  type: "config_update"
  config: {
    flush_interval_ms?: number   // Event gönderme aralığı (ms)
    batch_size?: number          // Toplu gönderim batch boyutu
    [key: string]: unknown       // Uygulamaya özel ek config
  }
}
```

**Örnek**

```json
{
  "type": "config_update",
  "config": {
    "flush_interval_ms": 3000,
    "batch_size": 20,
    "theme": "dark"
  }
}
```

---

### Server → SDK: `insight`

Insight Engine tarafından tetiklenir (Faz 6). Kullanıcıya gösterilecek mesajı içerir.

**Şema**

```typescript
{
  type: "insight"
  insight_id: string
  title: string
  body?: string
  action?: {
    type: "deeplink" | "url" | "dismiss"
    url?: string
  }
  display?: {
    style: "banner" | "modal" | "toast"
    duration_ms?: number
  }
}
```

**Örnek**

```json
{
  "type": "insight",
  "insight_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "title": "Özel fırsat!",
  "body": "Bugün sepetinizdeki ürünlerde %20 indirim",
  "action": {
    "type": "deeplink",
    "url": "app://promo/summer2026"
  },
  "display": {
    "style": "banner",
    "duration_ms": 5000
  }
}
```

---

## Portal Bağlantısı (`/portal`)

### Bağlanma

```bash
wscat -c ws://localhost:3001/portal
```

---

### Portal → Server: `subscribe`

Belirli bir uygulamanın canlı event akışına abone olur.

**Şema**

```typescript
{
  type: "subscribe"
  app_id: string    // UUID
}
```

**Örnek**

```json
{
  "type": "subscribe",
  "app_id": "737fb2df-6812-468d-9f70-ca1e70fed76f"
}
```

**Sunucu Yanıtı**

```json
{
  "type": "subscribed",
  "app_id": "737fb2df-6812-468d-9f70-ca1e70fed76f"
}
```

---

### Server → Portal: `live_event`

Bir SDK cihazından `screen_event` işlendiğinde abone olan tüm portal bağlantılarına yayınlanır.

**Şema**

```typescript
{
  type: "live_event"
  app_id: string
  device: {
    id: string
    platform: string       // "ios" | "android"
    os_version: string
    app_version: string
    model: string
  }
  screen: string
  event_type: string       // "screen_view" | "screen_exit" | ...
  ts: number               // Unix timestamp (ms)
}
```

**Örnek**

```json
{
  "type": "live_event",
  "app_id": "737fb2df-6812-468d-9f70-ca1e70fed76f",
  "device": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "platform": "ios",
    "os_version": "17.4",
    "app_version": "2.1.0",
    "model": "iPhone 15"
  },
  "screen": "CheckoutScreen",
  "event_type": "screen_view",
  "ts": 1713700000000
}
```

---

## Heartbeat (Ping/Pong)

Sunucu her **30 saniyede bir** tüm bağlantılara WebSocket `ping` çerçevesi gönderir.  
İstemci standart WebSocket `pong` yanıtı vermezse bağlantı sonlandırılır.

```
Server → Client : ping  (WS protocol frame)
Client → Server : pong  (WS protocol frame, otomatik)
```

Çoğu WS kütüphanesi (ws, OkHttp, URLSessionWebSocketTask) pong'u otomatik gönderir.

---

## Tam Akış Örneği — wscat ile Uçtan Uca Test

### Terminal 1 — Portal (observer)

```bash
wscat -c ws://localhost:3001/portal

# Bağlandıktan sonra:
> {"type":"subscribe","app_id":"737fb2df-6812-468d-9f70-ca1e70fed76f"}
< {"type":"subscribed","app_id":"737fb2df-6812-468d-9f70-ca1e70fed76f"}

# SDK event'leri gelince otomatik alınır:
< {"type":"live_event","app_id":"737fb2df-...","device":{...},"screen":"HomeScreen","event_type":"screen_view","ts":1713700000000}
```

### Terminal 2 — SDK (publisher)

```bash
wscat -c ws://localhost:3001/sdk

# 1. Bağlantıyı başlat
> {"type":"sdk_init","api_key":"173c3d5a...","device":{"id":"test-001","platform":"ios","os_version":"17.4","app_version":"1.0.0","model":"iPhone 15"}}
< {"type":"config_update","config":{"flush_interval_ms":3000}}

# 2. Ekran geçişleri gönder
> {"type":"screen_event","api_key":"173c3d5a...","device_id":"test-001","payload":{"screen":"HomeScreen","event":"screen_view","ts":1713700000000}}

> {"type":"screen_event","api_key":"173c3d5a...","device_id":"test-001","payload":{"screen":"HomeScreen","event":"screen_exit","ts":1713700010000,"duration_ms":10000}}

> {"type":"screen_event","api_key":"173c3d5a...","device_id":"test-001","payload":{"screen":"CheckoutScreen","event":"screen_view","ts":1713700010000,"props":{"cart_value":249.99}}}
```

### Terminal 3 — TimescaleDB doğrulama

```bash
docker exec -it insight_postgres psql -U insight -d insight_platform -c \
  "SELECT time, device_id, screen_name, event_type, duration_ms FROM screen_events ORDER BY time DESC LIMIT 10;"
```

---

## Node.js ile Programatik Örnek

```javascript
const WebSocket = require('ws')

// SDK bağlantısı
const sdk = new WebSocket('ws://localhost:3001/sdk')

sdk.on('open', () => {
  // 1. Handshake
  sdk.send(JSON.stringify({
    type: 'sdk_init',
    api_key: process.env.API_KEY,
    device: {
      id: 'node-test-device-001',
      platform: 'ios',
      os_version: '17.4',
      app_version: '1.0.0',
      model: 'iPhone 15'
    }
  }))
})

sdk.on('message', (data) => {
  const msg = JSON.parse(data)

  if (msg.type === 'config_update') {
    console.log('Config received:', msg.config)

    // Config alındıktan sonra event gönder
    sdk.send(JSON.stringify({
      type: 'screen_event',
      api_key: process.env.API_KEY,
      device_id: 'node-test-device-001',
      payload: {
        screen: 'HomeScreen',
        event: 'screen_view',
        ts: Date.now()
      }
    }))
  }

  if (msg.type === 'insight') {
    console.log('Insight received:', msg)
    // UI'da banner/modal göster
  }
})

// Portal bağlantısı
const portal = new WebSocket('ws://localhost:3001/portal')

portal.on('open', () => {
  portal.send(JSON.stringify({
    type: 'subscribe',
    app_id: process.env.APP_ID
  }))
})

portal.on('message', (data) => {
  const msg = JSON.parse(data)
  if (msg.type === 'live_event') {
    console.log(`[LIVE] ${msg.device.model} → ${msg.screen} (${msg.event_type})`)
  }
})
```

---

## Swift (iOS SDK) Örneği

```swift
import Foundation

class InsightSDKConnection: NSObject, URLSessionWebSocketDelegate {
    private var webSocketTask: URLSessionWebSocketTask?
    private let apiKey: String
    private let deviceId: String

    init(apiKey: String, deviceId: String) {
        self.apiKey = apiKey
        self.deviceId = deviceId
    }

    func connect() {
        let session = URLSession(configuration: .default, delegate: self, delegateQueue: nil)
        let url = URL(string: "ws://localhost:3001/sdk")!
        webSocketTask = session.webSocketTask(with: url)
        webSocketTask?.resume()
        receiveMessages()
    }

    func sendInit(platform: String, osVersion: String, appVersion: String, model: String) {
        let message: [String: Any] = [
            "type": "sdk_init",
            "api_key": apiKey,
            "device": [
                "id": deviceId,
                "platform": platform,
                "os_version": osVersion,
                "app_version": appVersion,
                "model": model
            ]
        ]
        send(message)
    }

    func sendScreenEvent(screen: String, event: String = "screen_view", durationMs: Int? = nil) {
        var payload: [String: Any] = [
            "screen": screen,
            "event": event,
            "ts": Int(Date().timeIntervalSince1970 * 1000)
        ]
        if let duration = durationMs { payload["duration_ms"] = duration }

        let message: [String: Any] = [
            "type": "screen_event",
            "api_key": apiKey,
            "device_id": deviceId,
            "payload": payload
        ]
        send(message)
    }

    private func send(_ dict: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: dict),
              let text = String(data: data, encoding: .utf8) else { return }
        webSocketTask?.send(.string(text)) { error in
            if let error { print("WS send error: \(error)") }
        }
    }

    private func receiveMessages() {
        webSocketTask?.receive { [weak self] result in
            switch result {
            case .success(let message):
                if case .string(let text) = message {
                    self?.handleMessage(text)
                }
                self?.receiveMessages()
            case .failure(let error):
                print("WS receive error: \(error)")
            }
        }
    }

    private func handleMessage(_ text: String) {
        guard let data = text.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type_ = json["type"] as? String else { return }

        switch type_ {
        case "config_update":
            print("Config updated:", json["config"] ?? [:])
        case "insight":
            print("Insight received:", json["title"] ?? "")
            // UI'da göster
        default:
            break
        }
    }
}
```

---

## Kotlin (Android SDK) Örneği

```kotlin
import okhttp3.*
import org.json.JSONObject

class InsightSDKConnection(
    private val apiKey: String,
    private val deviceId: String
) : WebSocketListener() {

    private var webSocket: WebSocket? = null
    private val client = OkHttpClient()

    fun connect() {
        val request = Request.Builder()
            .url("ws://localhost:3001/sdk")
            .build()
        webSocket = client.newWebSocket(request, this)
    }

    fun sendInit(platform: String, osVersion: String, appVersion: String, model: String) {
        val msg = JSONObject().apply {
            put("type", "sdk_init")
            put("api_key", apiKey)
            put("device", JSONObject().apply {
                put("id", deviceId)
                put("platform", platform)
                put("os_version", osVersion)
                put("app_version", appVersion)
                put("model", model)
            })
        }
        webSocket?.send(msg.toString())
    }

    fun sendScreenEvent(screen: String, event: String = "screen_view", durationMs: Int? = null) {
        val payload = JSONObject().apply {
            put("screen", screen)
            put("event", event)
            put("ts", System.currentTimeMillis())
            durationMs?.let { put("duration_ms", it) }
        }
        val msg = JSONObject().apply {
            put("type", "screen_event")
            put("api_key", apiKey)
            put("device_id", deviceId)
            put("payload", payload)
        }
        webSocket?.send(msg.toString())
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
        val json = JSONObject(text)
        when (json.getString("type")) {
            "config_update" -> println("Config: ${json.getJSONObject("config")}")
            "insight"       -> println("Insight: ${json.getString("title")}")
        }
    }

    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        println("WS error: ${t.message}")
    }
}
```
