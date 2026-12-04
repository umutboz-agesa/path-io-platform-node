/**
 * Cihaz kimliğini insan okunur hâle getirme.
 *
 * Portalde cihaz listesi ham `model` alanını gösteriyordu; bu alan Apple'ın donanım
 * tanımlayıcısı (`iPhone17,1`) ve simülatörde Mac'in mimarisi ("arm64") oluyor. İkisi de
 * operatöre "hangi telefon bu?" sorusunu yanıtlamıyor — listedeki satırlar birbirinden
 * ayırt edilemiyordu.
 *
 * Tanımlayıcı → pazarlama adı eşlemesi burada. Eşleşme yoksa UYDURULMUYOR: cihaz ailesi
 * ("iPhone") + ham tanımlayıcı gösteriliyor, böylece yeni bir model çıktığında liste yanlış
 * isim vermek yerine dürüstçe eksik kalıyor.
 */

/** Simülatörün `uname()` üzerinden bildirdiği mimariler. */
const SIMULATOR_ARCHS = new Set(['arm64', 'x86_64', 'i386', 'arm64e'])

const APPLE_MODELS: Record<string, string> = {
  // iPhone — 12 ve sonrası
  'iPhone13,1': 'iPhone 12 mini',
  'iPhone13,2': 'iPhone 12',
  'iPhone13,3': 'iPhone 12 Pro',
  'iPhone13,4': 'iPhone 12 Pro Max',
  'iPhone14,2': 'iPhone 13 Pro',
  'iPhone14,3': 'iPhone 13 Pro Max',
  'iPhone14,4': 'iPhone 13 mini',
  'iPhone14,5': 'iPhone 13',
  'iPhone14,6': 'iPhone SE (3. nesil)',
  'iPhone14,7': 'iPhone 14',
  'iPhone14,8': 'iPhone 14 Plus',
  'iPhone15,2': 'iPhone 14 Pro',
  'iPhone15,3': 'iPhone 14 Pro Max',
  'iPhone15,4': 'iPhone 15',
  'iPhone15,5': 'iPhone 15 Plus',
  'iPhone16,1': 'iPhone 15 Pro',
  'iPhone16,2': 'iPhone 15 Pro Max',
  'iPhone17,1': 'iPhone 16 Pro',
  'iPhone17,2': 'iPhone 16 Pro Max',
  'iPhone17,3': 'iPhone 16',
  'iPhone17,4': 'iPhone 16 Plus',
  'iPhone17,5': 'iPhone 16e',

  // iPad — yaygın olanlar
  'iPad13,1': 'iPad Air (4. nesil)',
  'iPad13,2': 'iPad Air (4. nesil)',
  'iPad13,16': 'iPad Air (5. nesil)',
  'iPad13,17': 'iPad Air (5. nesil)',
  'iPad14,1': 'iPad mini (6. nesil)',
  'iPad14,2': 'iPad mini (6. nesil)',
  'iPad14,3': 'iPad Pro 11" (4. nesil)',
  'iPad14,4': 'iPad Pro 11" (4. nesil)',
  'iPad14,5': 'iPad Pro 12.9" (6. nesil)',
  'iPad14,6': 'iPad Pro 12.9" (6. nesil)',
}

/** `iPhone18,3` gibi haritada olmayan tanımlayıcılardan cihaz ailesini çıkarır. */
function appleFamily(identifier: string): string | null {
  const match = /^(iPhone|iPad|iPod|Watch|AppleTV|Mac)\d/.exec(identifier)
  if (!match) {
    return null
  }
  return match[1] === 'iPod' ? 'iPod touch' : match[1] === 'Watch' ? 'Apple Watch' : match[1]
}

/**
 * Listede gösterilecek ad. `platform` Android ise model zaten okunabilir olduğu için
 * (ör. "Pixel 8", "SM-S921B") olduğu gibi geçiriliyor.
 */
export function deviceModelName(model: string | null | undefined, platform?: string): string {
  const raw = (model ?? '').trim()
  if (!raw) {
    return 'Bilinmeyen cihaz'
  }
  if (SIMULATOR_ARCHS.has(raw)) {
    return 'Simülatör'
  }
  if (platform === 'android') {
    return raw
  }
  const known = APPLE_MODELS[raw]
  if (known) {
    return known
  }
  const family = appleFamily(raw)
  return family ? `${family} (${raw})` : raw
}

/** Pazarlama adı bulunduğunda ham tanımlayıcı ikincil bilgi olarak gösterilir. */
export function deviceModelDetail(model: string | null | undefined): string | null {
  const raw = (model ?? '').trim()
  if (!raw || SIMULATOR_ARCHS.has(raw)) {
    return raw ? raw : null
  }
  return APPLE_MODELS[raw] ? raw : null
}

/** "3 dk önce" / "2 gün önce" — cihazları ayırt etmenin en pratik yolu son görülme. */
export function relativeTime(iso: string | null | undefined): string {
  if (!iso) {
    return 'hiç görülmedi'
  }
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) {
    return 'bilinmiyor'
  }
  const seconds = Math.round((Date.now() - then) / 1000)
  if (seconds < 0) {
    return 'az önce'
  }
  if (seconds < 60) {
    return `${seconds} sn önce`
  }
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) {
    return `${minutes} dk önce`
  }
  const hours = Math.round(minutes / 60)
  if (hours < 24) {
    return `${hours} sa önce`
  }
  const days = Math.round(hours / 24)
  if (days < 30) {
    return `${days} gün önce`
  }
  const months = Math.round(days / 30)
  return months < 12 ? `${months} ay önce` : `${Math.round(months / 12)} yıl önce`
}

/** Son 15 dakikada görülen cihaz "aktif" sayılır — test cihazını bulmayı kolaylaştırır. */
export function isRecentlyActive(iso: string | null | undefined): boolean {
  if (!iso) {
    return false
  }
  const then = new Date(iso).getTime()
  return !Number.isNaN(then) && Date.now() - then < 15 * 60 * 1000
}
