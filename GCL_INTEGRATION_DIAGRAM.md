# GCL Integration Architecture Diagram

## Full System Flow

```mermaid
flowchart TB
    subgraph GCP["Google Cloud Platform"]
        GCL["Google Cloud Logging\n(web servis hataları\nsatın alma akışı adımları)"]
        LR["Log Router Sink\nfilter: jsonPayload.device_id != ''"]
        PS["Pub/Sub Topic\nappinsight-events"]
        SUB["Pub/Sub Subscription\nappinsight-events-sub\n(pull mode)"]

        GCL --> LR --> PS --> SUB
    end

    subgraph MOBILE["iOS / Android"]
        SDK["AppInsight SDK\n(screen events)\nscreenDidAppear\nscreenDidDisappear\ndwell timers"]
    end

    subgraph BACKEND["Backend — Node.js / Fastify"]
        WS["WebSocket Server\n:3001"]
        INIT["sdkInitHandler\ncollectPendingForDevice"]
        SCR["screenEventHandler"]

        BRIDGE["gclBridge Worker\n(pull, her 1s)\nnormalize → GclEvent"]

        subgraph STREAMS["Redis Streams"]
            S1["events:{appId}\n(SDK screen events)"]
            S2["ext_events:{appId}\n(GCL external events)"]
        end

        subgraph CONSUMERS["Stream Consumers"]
            EP["eventProcessor\n(TimescaleDB insert\nportal broadcast)"]
            FM["funnelMatcher\n(her iki stream'i dinler)\nmatchesStep:\n  source=sdk  → ekran adı\n  source=external → eventName\n                   + properties filter"]
        end

        IE["insightEngine\ndispatch()\npushToDevice()"]
        PEND["pending_insight\nRedis queue\n(offline cihaz)"]

        WS --> INIT
        WS --> SCR
        SCR --> S1
        SUB --> BRIDGE --> S2

        S1 --> EP
        S1 --> FM
        S2 --> FM

        FM --> IE
        IE -->|"success"| WS
        IE -->|"offline"| PEND
        PEND -->|"sdk_init'te"| INIT
    end

    subgraph DB["Veritabanlar"]
        PG["PostgreSQL\nfunnels · insights\nexternal_event_types\ninsight_deliveries"]
        TS["TimescaleDB\nscreen_events (hypertable)\nexternal_events (hypertable)"]
        RD["Redis\nevents stream\next_events stream\nfunnel_state\nfunnel_visit_fired\ninsight_sent\ninsight_optout\npending_insight"]
    end

    subgraph PORTAL["Web Portal — React"]
        FB["FunnelBuilder\nAdım türü:\n  SDK Ekranı\n  Harici Event (GCL)\nEvent type dropdown\nProperty filter"]
        DASH["Dashboard\nConversion Rate\nEn sık GCL event'ler\nDevice timeline\n(SDK + GCL birlikte)"]
    end

    SDK <-->|"WebSocket\nscreen_event\ninsight_push\npending_insights\nforce_clear_optout"| WS
    INIT -->|"pending_insights"| SDK

    FM <--> RD
    IE <--> RD
    EP --> TS
    BRIDGE --> TS
    FM <--> PG
    IE <--> PG

    PORTAL <-->|"REST API :3000"| BACKEND
    FB --> PG
    DASH <--> TS
    DASH <--> PG
```

---

## Funnel Step Matching Logic

```mermaid
flowchart TD
    EV["Event geldi\n(events veya ext_events stream'den)"]
    SRC{"source?"}

    EV --> SRC

    SRC -->|"sdk"| SDK_M["screenMatches:\n  exact / prefix / regex\n+\neventType match:\n  appeared / disappeared / dwell\n+\nminDurationMs check"]

    SRC -->|"external"| EXT_M["eventName match:\n  'payment_error'\n  'purchase_step_1'\n  vb.\n+\nproperties filter:\n  errorCode == TIMEOUT\n  amount > 1000\n  vb."]

    SDK_M --> MATCH{"Adım eşleşti?"}
    EXT_M --> MATCH

    MATCH -->|"Evet + tek adımlı funnel"| GUARD["funnel_visit_fired\nguard kontrolü\n(session_once / screen_visit)"]
    MATCH -->|"Evet + çok adımlı funnel"| STATE["funnel_state güncelle\ncurrentStep++"]
    MATCH -->|"Hayır"| SKIP["Atla"]

    GUARD -->|"İlk kez"| TRIGGER["insightEngine.evaluate()\n→ dispatch()\n→ pushToDevice()"]
    GUARD -->|"Zaten tetiklendi"| SKIP
    STATE -->|"Son adım"| TRIGGER
```

---

## Karma (Mixed) Funnel Örneği — "Satın Alma Drop-off Recovery"

```mermaid
sequenceDiagram
    participant APP as iOS App
    participant SDK as AppInsight SDK
    participant BE as Backend
    participant GCL as Google Cloud Logging
    participant FM as funnelMatcher

    APP->>SDK: CheckoutScreen appeared
    SDK->>BE: screen_event {screen: CheckoutScreen, event: appeared}
    BE->>BE: events:{appId} stream'e yaz
    FM->>FM: Adım 1 eşleşti → funnel_state kaydet

    Note over APP,GCL: Kullanıcı ödeme adımında işlemi bırakıyor

    APP->>GCL: API çağrısı → purchase_abandoned log
    GCL->>BE: Pub/Sub → gclBridge normalize
    BE->>BE: ext_events:{appId} stream'e yaz
    FM->>FM: Adım 2 eşleşti → Funnel tamamlandı!

    BE->>SDK: insight_push {title: "Yardım edelim mi?"}
    SDK->>APP: Banner göster
```

---

## FAZ Zaman Çizelgesi

```mermaid
gantt
    title GCL Entegrasyon Fazları
    dateFormat  YYYY-MM-DD
    section FAZ 1 — GCP Pipeline
    GCP Log Router + Pub/Sub kurulum   :f1a, 2026-04-27, 1d
    gclBridge worker (backend)         :f1b, after f1a, 1d
    Test: event stream doğrulama       :f1c, after f1b, 0.5d

    section FAZ 2 — Funnel Engine
    FunnelStep source field + migration :f2a, after f1c, 0.5d
    funnelMatcher ext_events desteği   :f2b, after f2a, 1d

    section FAZ 3 — API
    external_event_types tablo + route :f3a, after f2b, 0.5d

    section FAZ 4 — Portal UI
    FunnelBuilder harici event adımı   :f4a, after f3a, 1.5d

    section FAZ 5 — Analitik
    TimescaleDB ext hypertable         :f5a, after f4a, 0.5d
    Dashboard widget                   :f5b, after f5a, 1d
```
