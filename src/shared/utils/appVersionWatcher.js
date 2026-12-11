/**
 * appVersionWatcher.js
 *
 * Avisa al usuario cuando hay una versión nueva de la app publicada y le deja
 * actualizar con un toque. Resuelve el caso de la pestaña/PWA que se quedó
 * abierta con una versión vieja y, tras un deploy, falla con
 * "Failed to fetch dynamically imported module".
 *
 * Cómo detecta la versión nueva:
 *  - Cada build incrusta su id en el JS (__APP_BUILD_ID__) y lo publica en
 *    /version.json (sin caché).
 *  - Se consulta /version.json al abrir, al volver a la app y cada 5 minutos.
 *    Si el id publicado es distinto al del JS en ejecución, aparece la franja.
 *  - También aparece si falla la carga de una vista incluso tras recargar
 *    (evento 'app:chunk-load-failed' de dynamicImport.js).
 *
 * "Toca para actualizar": borra las cachés del service worker, actualiza el
 * service worker y recarga la página completa.
 */

/* global __APP_BUILD_ID__ */
const INTERVALO_MS = 5 * 60 * 1000
const ID_BANNER = 'app-update-banner'
const CLAVE_RELOAD = 'dynImportReload'

/** Id del build que se está ejecutando ('dev' si no está definido). */
export function idBuildActual() {
  return typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev'
}

/** ¿El id publicado difiere del que corre? En dev nunca se avisa. */
export function hayVersionNueva(idActual, idPublicado) {
  if (!idActual || !idPublicado) return false
  if (idActual === 'dev') return false
  return String(idActual) !== String(idPublicado)
}

/** Consulta /version.json sin caché. Devuelve el id o null si no se pudo. */
export async function consultarVersionPublicada(fetchFn = globalThis.fetch) {
  try {
    const res = await fetchFn(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res || !res.ok) return null
    const tipo = res.headers?.get?.('content-type') || ''
    if (tipo && !tipo.includes('json')) return null // el servidor devolvió el HTML de la app
    const data = await res.json()
    return data?.id ? String(data.id) : null
  } catch {
    return null
  }
}

/** Borra cachés, actualiza el service worker y recarga la página completa. */
export async function actualizarAplicacion({ doc = document, win = window } = {}) {
  try { win.sessionStorage.removeItem(CLAVE_RELOAD) } catch { /* noop */ }
  try {
    if (win.caches?.keys) {
      const keys = await win.caches.keys()
      await Promise.all(keys.map((k) => win.caches.delete(k)))
    }
  } catch { /* noop */ }
  try {
    const regs = (await win.navigator?.serviceWorker?.getRegistrations?.()) || []
    await Promise.all(regs.map((r) => r.update().catch(() => {})))
  } catch { /* noop */ }
  void doc
  win.location.reload()
}

/** Muestra la franja fija arriba. Idempotente: no duplica. */
export function mostrarFranjaActualizacion({ doc = document, onActualizar = actualizarAplicacion } = {}) {
  if (!doc || doc.getElementById(ID_BANNER)) return null

  const franja = doc.createElement('div')
  franja.id = ID_BANNER
  franja.setAttribute('role', 'status')
  franja.setAttribute('aria-live', 'polite')
  franja.innerHTML = `
    <button type="button" class="app-update-banner__btn">
      <i class="bi bi-arrow-clockwise" aria-hidden="true"></i>
      <span><strong>Hay una versión nueva.</strong> Toca para actualizar</span>
    </button>`
  Object.assign(franja.style, {
    position: 'fixed', top: '0', left: '0', right: '0', zIndex: '99999',
    background: '#0ea5e9', color: '#fff', textAlign: 'center',
    paddingTop: 'env(safe-area-inset-top, 0px)',
    boxShadow: '0 2px 8px rgba(0,0,0,.25)',
  })
  const btn = franja.querySelector('button')
  Object.assign(btn.style, {
    width: '100%', background: 'transparent', color: 'inherit', border: '0',
    padding: '0.65rem 1rem', fontSize: '0.9rem', cursor: 'pointer',
    display: 'flex', gap: '0.5rem', alignItems: 'center', justifyContent: 'center',
  })
  btn.addEventListener('click', () => {
    btn.disabled = true
    btn.querySelector('span').textContent = 'Actualizando…'
    onActualizar()
  })
  doc.body.appendChild(franja)
  return franja
}

/**
 * Arranca la vigilancia. Devuelve una función para detenerla.
 * @param {{ intervaloMs?: number, win?: Window, doc?: Document, fetchFn?: Function }} [opts]
 */
export function iniciarVigilanciaVersion({
  intervaloMs = INTERVALO_MS,
  win = typeof window !== 'undefined' ? window : null,
  doc = typeof document !== 'undefined' ? document : null,
  fetchFn,
} = {}) {
  if (!win || !doc) return () => {}
  const idActual = idBuildActual()
  if (idActual === 'dev') return () => {}

  let avisado = false
  const avisar = () => {
    if (avisado) return
    avisado = true
    mostrarFranjaActualizacion({ doc })
  }

  const verificar = async () => {
    if (avisado) return
    const publicado = await consultarVersionPublicada(fetchFn)
    if (hayVersionNueva(idActual, publicado)) avisar()
  }

  const alVolver = () => { if (doc.visibilityState === 'visible') verificar() }
  doc.addEventListener('visibilitychange', alVolver)
  win.addEventListener('app:chunk-load-failed', avisar)
  const timer = win.setInterval(verificar, intervaloMs)
  verificar()

  return () => {
    doc.removeEventListener('visibilitychange', alVolver)
    win.removeEventListener('app:chunk-load-failed', avisar)
    win.clearInterval(timer)
  }
}
