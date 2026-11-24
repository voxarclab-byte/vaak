/** True only inside the Capacitor iOS app. The website and Android shell stay false. */
export function isIosApp(): boolean {
  if (typeof window === 'undefined') return false
  const cap = (window as unknown as {
    Capacitor?: { getPlatform?: () => string; isNativePlatform?: () => boolean }
  }).Capacitor
  return cap?.isNativePlatform?.() === true && cap.getPlatform?.() === 'ios'
}
