# AppInsight iOS SDK — 1.0.0

Real-time screen tracking, session management, and actionable insight delivery for iOS apps.

---

## Requirements

| | Minimum |
|---|---|
| iOS | 15.0 |
| Swift | 5.7 |
| Xcode | 14.0 |

---

## Installation

### Swift Package Manager

In Xcode: **File → Add Package Dependencies**

```
https://github.com/umutboz-agesa/app-insight-ios-sdk
```

Or add to your `Package.swift`:

```swift
dependencies: [
    .package(url: "https://github.com/umutboz-agesa/app-insight-ios-sdk", from: "1.0.0")
],
targets: [
    .target(name: "YourApp", dependencies: ["AppInsightSDK"])
]
```

---

## Quick Start

### 1. Initialize the SDK

Call `AppInsight.shared.initialize(...)` once at app launch — typically in `AppDelegate` or your `@main` App struct.

```swift
import AppInsightSDK

@main
struct MyApp: App {
    init() {
        AppInsight.shared.initialize(
            apiKey: "your-api-key",
            deviceId: UIDevice.current.identifierForVendor!.uuidString
        )
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
```

> The SDK connects via WebSocket, performs the handshake, and starts a new session automatically. If the API key or bundle ID does not match the server configuration, the connection is closed and no tracking occurs.

### 2. Track Screens

Call `screenDidAppear` / `screenDidDisappear` inside your view lifecycle:

```swift
struct HomeView: View {
    var body: some View {
        Text("Home")
            .onAppear  { AppInsight.shared.screenDidAppear("home") }
            .onDisappear { AppInsight.shared.screenDidDisappear("home") }
    }
}
```

For UIKit:

```swift
class HomeViewController: UIViewController {
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        AppInsight.shared.screenDidAppear("home")
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        AppInsight.shared.screenDidDisappear("home")
    }
}
```

### 3. Receive Insights

Register a handler to receive insights pushed from the portal:

```swift
AppInsight.shared.onInsight = { insight in
    print("Insight received:", insight.title)
    print("Body:", insight.body ?? "")
    print("Data:", insight.data)          // [String: Any]
    print("Target screen:", insight.targetScreen ?? "any")

    // Show your custom UI, trigger an action, etc.
}
```

### 4. Receive Data Pushes

Listen for arbitrary data events sent from the portal (without a saved insight record):

```swift
AppInsight.shared.onDataPush = { event, data in
    print("Event:", event)     // e.g. "promo_banner"
    print("Data:", data)       // [String: Any]
}
```

---

## API Reference

### `AppInsight.shared`

Singleton access point for all SDK functions.

---

### `initialize(apiKey:deviceId:serverURL:)`

Establishes the WebSocket connection and starts the session.

```swift
func initialize(
    apiKey: String,
    deviceId: String,
    serverURL: URL = URL(string: "ws://your-server:3001")!
)
```

| Parameter | Type | Description |
|---|---|---|
| `apiKey` | `String` | API key from the portal (Settings → SDK Config) |
| `deviceId` | `String` | Stable unique identifier for the device |
| `serverURL` | `URL` | WebSocket server URL (default: configured at build time) |

The SDK will automatically:
- Generate a `sessionId` (UUID) for this launch
- Send `sdk_init` with `api_key`, `device_id`, `session_id`, `platform: "ios"`, `bundle_id`, `app_version`, `os_version`, `model`
- On `init_ok`: proceed with tracking
- On `init_error`: close the connection silently, stop all tracking

---

### `screenDidAppear(_ name: String)`

Reports that a screen became visible.

```swift
func screenDidAppear(_ name: String)
```

| Parameter | Type | Description |
|---|---|---|
| `name` | `String` | Screen identifier (e.g. `"home"`, `"product_detail"`) |

Sends a `screen_event` message of type `appeared` with the current timestamp. Unknown screen names are automatically registered in the portal.

---

### `screenDidDisappear(_ name: String)`

Reports that a screen is no longer visible and sends duration.

```swift
func screenDidDisappear(_ name: String)
```

Sends a `screen_event` of type `disappeared` with the elapsed time since `screenDidAppear`.

---

### `onInsight`

Callback invoked when the portal pushes an insight to this device.

```swift
var onInsight: ((InsightMessage) -> Void)?
```

`InsightMessage` properties:

| Property | Type | Description |
|---|---|---|
| `id` | `String` | Insight record ID |
| `title` | `String` | Insight title |
| `body` | `String?` | Optional message body |
| `data` | `[String: Any]` | Arbitrary payload defined in the portal |
| `targetScreen` | `String?` | Screen name this insight is intended for, or `nil` for any screen |

> The SDK delivers the insight regardless of the current screen. Your app decides whether to show it based on `targetScreen`.

---

### `onDataPush`

Callback invoked for ad-hoc data pushes (not saved as insights).

```swift
var onDataPush: ((_ event: String, _ data: [String: Any]) -> Void)?
```

| Parameter | Type | Description |
|---|---|---|
| `event` | `String` | Event name defined in the portal |
| `data` | `[String: Any]` | Arbitrary payload |

---

### `disconnect()`

Closes the WebSocket connection and ends the session.

```swift
func disconnect()
```

Call this if you need to explicitly stop tracking (e.g. user logs out). The server will mark the session as ended.

---

## Session Lifecycle

| Event | SDK action |
|---|---|
| `AppInsight.shared.initialize(...)` called | New `sessionId` (UUID) generated, WS connects |
| Handshake succeeds (`init_ok`) | Session recorded in backend, tracking begins |
| Handshake fails (`init_error`) | Connection closed, no events sent |
| App goes to background | Connection remains open |
| App terminates / `disconnect()` called | WS closes, backend marks `ended_at` |

Each install+launch combination produces a unique session. The portal's **Cihazlar** page groups sessions by `deviceId`.

---

## WebSocket Protocol

The SDK communicates exclusively over a native `URLSessionWebSocketTask` connection — no third-party dependencies.

### Messages sent by SDK

#### `sdk_init`
```json
{
  "type": "sdk_init",
  "api_key": "ak_...",
  "device_id": "550e8400-...",
  "session_id": "a1b2c3d4-...",
  "platform": "ios",
  "bundle_id": "com.example.app",
  "app_version": "2.1.0",
  "os_version": "18.3.1",
  "model": "iPhone 16 Pro"
}
```

#### `screen_event`
```json
{
  "type": "screen_event",
  "screen_name": "home",
  "event": "appeared",
  "session_id": "a1b2c3d4-...",
  "timestamp": "2026-04-22T10:30:00.000Z",
  "duration_ms": null
}
```
```json
{
  "type": "screen_event",
  "screen_name": "home",
  "event": "disappeared",
  "session_id": "a1b2c3d4-...",
  "timestamp": "2026-04-22T10:30:45.000Z",
  "duration_ms": 45120
}
```

### Messages received by SDK

#### `init_ok`
```json
{
  "type": "init_ok",
  "app_id": "uuid",
  "session_id": "a1b2c3d4-..."
}
```

#### `init_error`
```json
{
  "type": "init_error",
  "code": "BUNDLE_ID_MISMATCH",
  "message": "Bundle ID does not match app configuration"
}
```

Possible codes: `UNAUTHORIZED`, `BUNDLE_ID_MISMATCH`, `APP_NOT_FOUND`, `INTERNAL`

#### `insight_push`
```json
{
  "type": "insight_push",
  "insight_id": "uuid",
  "title": "Special Offer",
  "body": "Tap to claim your discount",
  "data": { "discount_code": "SAVE20", "expires_at": "2026-05-01" },
  "target_screen": "product_detail"
}
```

#### `data_push`
```json
{
  "type": "data_push",
  "event": "promo_banner",
  "data": { "image_url": "https://...", "cta": "Shop Now" }
}
```

#### `config_update`
```json
{
  "type": "config_update",
  "config": { ... },
  "screens": [ { "id": "uuid", "name": "home", "displayName": "Home" } ]
}
```

---

## Error Codes

| Code | Meaning |
|---|---|
| `UNAUTHORIZED` | API key not found or invalid |
| `BUNDLE_ID_MISMATCH` | `bundle_id` in `sdk_init` doesn't match the app's configured iOS bundle ID |
| `APP_NOT_FOUND` | App record deleted from the portal |
| `INTERNAL` | Unexpected server error |

---

## Privacy

- No analytics collected by the SDK itself
- `deviceId` is provided by your app — use `UIDevice.current.identifierForVendor` (resets on uninstall) or your own stable identifier
- All data flows exclusively to your self-hosted backend
- No third-party dependencies

---

## Changelog

### 1.0.0 (2026-04-22)
- Initial release
- WebSocket-based real-time screen tracking
- Session lifecycle management (start / end)
- `insight_push` delivery with arbitrary data payloads
- `data_push` for ad-hoc events
- `target_screen` filtering support
- Automatic screen registration on first appearance
- `init_error` / `init_ok` handshake with connection close on failure
- Bundle ID validation (iOS-specific check)
- Zero external dependencies (URLSessionWebSocketTask)

---

*AppInsight iOS SDK — © 2026 Agesa*
