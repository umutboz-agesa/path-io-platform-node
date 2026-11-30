# iOS SDK Entegrasyonu

Son güncelleme: 2026-11-30 · SDK: **v1.5.0** · Min iOS 15 · Swift 5.7+ · SPM · sıfır bağımlılık

Bu doküman **uygulama tarafını** anlatır: AppInsight SDK'sını bir iOS uygulamasına nasıl
bağlarsınız, UIKit ve SwiftUI'da ekran takibi nasıl kurulur, backend tarafında neyin hazır
olması gerekir.

> **API referansı burada değil.** Sınıf, metot ve tip dökümü tek kaynakta tutuluyor:
> [SDK reposunun README'si](https://github.com/umutboz-agesa/app-insight-ios-sdk#readme).
> Bu dosya onu tekrarlamaz; tekrarlanan doküman ayrışır.

---

## 1. Kurulum

Swift Package Manager:

```swift
.package(url: "https://github.com/umutboz-agesa/app-insight-ios-sdk", from: "1.5.0")
```

Xcode'da güncelleme: **File → Packages → Update to Latest Package Versions**

---

## 2. Başlatma

Uygulama açılışında bir kez — tipik olarak `AppDelegate` ya da `SceneDelegate` içinde:

```swift
func initAppInsights() {
    AppInsight.shared.isDebug = true
    AppInsight.shared.initialize(
        apiKey: "960bdfba96b7898dfcfc56908c6d42b3825aa230e048755fc56a581a78599dbd",
        deviceId: ADSUtils.getUUID(),
        environment: .prod
    )

    AppInsight.shared.onInsightAction = { insight in
        if let url = insight.action?.url {
            DeeplinkRouter.handle(url)
        }
    }
}
```

| Parametre | Kim sağlar | Not |
|---|---|---|
| `apiKey` | Portal → uygulama kaydı | Backend bunu uygulamayla eşler |
| `deviceId` | **Uygulama** | SDK üretmez — kalıcı tutulmalı, yoksa cihaz her açılışta yeni sayılır |
| `environment` | Uygulama | `.prod` · `.custom(URL)` yerel test için |

`sessionId`'yi SDK kendisi üretir; her `initialize()` yeni bir oturumdur.

`isDebug = true` yalnız Xcode konsoluna log basar, bağlantı davranışını değiştirmez.

---

## 3. Ekran takibi — UIKit

### Önerilen: `InsightBaseViewController`

Projede zaten bir `BaseViewController` varsa, onu SDK'nın base'inden türetmek yeterli —
ekranlar hiç değişmez:

```swift
// Uygulamada bir kez:
class BaseViewController: InsightBaseViewController { }

// Her ekran, olduğu gibi kalır:
class HomeViewController: BaseViewController { }
```

`viewDidAppear` / `viewDidDisappear` override etmeye gerek yok.

### Miras zinciri değiştirilemiyorsa

```swift
class HomeViewController: SomeOtherBaseViewController {
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        AppInsight.shared.screenDidAppear(for: self)
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        AppInsight.shared.screenDidDisappear(for: self)
    }
}
```

---

## 4. Ekran takibi — SwiftUI

SwiftUI'da her ekran ayrı bir `UIViewController` değildir; hepsi tek bir
`UIHostingController` içinde render edilir. Bu yüzden UIKit'teki base-class yaklaşımının
doğrudan karşılığı yoktur — ekran adı **tip üzerinden** verilir.

### Önerilen: `InsightBaseView`

`InsightBaseViewController`'ın SwiftUI karşılığı. Ekran başına tek iş: `View` yerine bu
protokole conform etmek ve `body`'yi `screenBody` olarak adlandırmak.

```swift
struct HomeView: InsightBaseView {
    var screenBody: some View {
        VStack { Text("Ana sayfa") }
    }
}
// → ekran adı "HomeView"
```

UIKit'teki `BaseViewController` kalıbının birebir karşılığı, ara protokolle:

```swift
// Uygulamada bir kez:
protocol BaseView: InsightBaseView {}

// Her ekran — SDK'yı hiç bilmez:
struct HomeView: BaseView {
    var screenBody: some View { ... }
}
```

Ortak davranış (tema, safe area, ortak toolbar) eklemek isterseniz `BaseView`
extension'ında `screenBody`'yi sarmalayabilirsiniz.

### Tek tük ekranlar için modifier

```swift
struct HomeView: View {
    var body: some View {
        Text("Ana sayfa")
            .trackScreen("HomeView")
    }
}
```

`InsightBaseView` de arka planda bunu kullanır; davranış aynıdır.

### SwiftUI'a özgü iki davranış

**Arka plan.** SwiftUI uygulama arka plana alınırken `onDisappear` çağırmaz. SDK bunu
`scenePhase` üzerinden ele alır: arka plana geçişte `disappeared`, öne dönüşte `appeared`
gönderir. `.inactive` (bildirim merkezi, sistem alert'i) geçici kabul edilip yok sayılır.

**Bilinen sınırlar.**

- `TabView` ekranda olmayan tab'ları önceden render edebilir; görünmeyen tab için
  `appeared` düşebilir.
- `.sheet` / `.fullScreenCover` altındaki ekran `onDisappear` almaz; iki ekran aynı anda
  aktif görünür. Dwell süreleri buna göre okunmalıdır.

---

## 5. UIKit ve SwiftUI karşılaştırması

| | UIKit | SwiftUI |
|---|---|---|
| Önerilen yol | `InsightBaseViewController` miras | `InsightBaseView` protokol |
| Ekran adı kaynağı | Sınıf adı | Struct tip adı |
| Ekran başına iş | Yok (base değişir) | `body` → `screenBody` |
| Tekil çözüm | `screenDidAppear(for:)` | `.trackScreen("Ad")` |
| Adı değiştirme | `override var screenName` | `var screenName: String` |
| Arka plan takibi | `viewDidDisappear` yeterli | `scenePhase` ile ele alınır |

---

## 6. Ekran adı kuralı — en sık yapılan hata

**Ekran adı ham sınıf/tip adıdır. Hiçbir sonek kırpılmaz.**

```
HomeViewController  →  "HomeViewController"     ✅
HomeViewController  →  "Home"                   ❌ SDK bunu üretmez
```

Portaldeki funnel adımının `screen` alanı bu değerle **birebir** aynı olmalıdır. Eşleşmezse
funnel sessizce hiç tetiklenmez — ne uygulamada ne sunucuda hata görünür. Ekranın
portalde göründüğünü **Activity Log**'dan doğrulayın.

---

## 7. Insight'ları karşılama

```swift
AppInsight.shared.onInsightAction = { insight in
    guard let action = insight.action else { return }
    switch action.type {
    case "url":      if let u = action.url { UIApplication.shared.open(URL(string: u)!) }
    case "deeplink": DeeplinkRouter.handle(action.url ?? "")
    case "redirect": Router.push(page: action.page)
    default:         break
    }
}
```

Banner / modal / toast'ı SDK kendisi çizer. Kendi tasarımınızı kullanmak isterseniz
`AppInsight.shared.presenter` ile `InsightPresenting` uygulaması verebilirsiniz.

Aksiyon tipleri: `deeplink` · `url` · `dismiss` · `redirect` · `return_to` · `set_value`.

---

## 8. Backend tarafında ne hazır olmalı

Uygulama bağlanmadan önce portalde şunlar kurulu olmalı:

1. **Uygulama kaydı** — `api_key` buradan alınır, `is_active = true` olmalı.
2. **Bundle ID eşlemesi** — o platform için tanımlıysa uygulamanın `bundle_id`'si **birebir**
   eşleşmeli. Eşleşmezse bağlantı `init_error · UNAUTHORIZED · Bundle ID mismatch` ile
   reddedilir. Tanımlı değilse kontrol yapılmaz.
3. **Funnel tanımı** — adım `screen` değerleri §6'daki kurala uymalı.

Bağlantı akışının tamamı (hangi mesaj ne zaman gider, ne döner) ayrı dokümanda:
**SDK Bağlantı Akışı**.

---

## 9. Sürüm geçmişi — dönüm noktaları

51 sürüm yayımlandı. Entegrasyonu etkileyenler:

| Sürüm | Tarih | Değişiklik |
|---|---|---|
| **v1.5.0** | 2026-07-31 | **SwiftUI desteği** — `InsightBaseView` + `scenePhase` ile arka plan takibi |
| v1.4.17–20 | 2026-05-12 | `url` aksiyonu; App Store bağlantıları için Universal Link → `itms-apps` → Safari sırası |
| v1.4.3 | 2026-05-05 | Aynı anda birden fazla aktif ekran takibi; iOS 15+ arayüz yenilemesi |
| v1.4.0 | 2026-05-03 | `set_value` aksiyonu ve `setInput(_:key:screen:)` ile form alanı doldurma |
| v1.3.1 | 2026-05-02 | `return_to` aksiyonu — SDK otomatik geri döner |
| v1.3.0 | 2026-05-02 | `target_screens` dizisi — bir insight birden çok ekranda gösterilebilir |
| v1.2.7 | 2026-04-27 | `action_clicked` yerel opt-out yazar — insight tekrar gösterilmez |
| v1.1.7 | 2026-04-25 | Eski `URLSession` delegate geri çağrısı yeni bağlantıyı kesiyordu |
| v1.1.6 | 2026-04-25 | `timeoutIntervalForRequest = 0` — bağlantı 10 saniyede kopuyordu |
| v1.1.4 | 2026-04-25 | **Sonek kırpma kaldırıldı** — ekran adı ham sınıf adı oldu (§6) |

Tam liste: `git tag` ya da SDK reposunun commit geçmişi.

---

*AppInsight iOS SDK entegrasyonu — © 2026 AgeSA*
