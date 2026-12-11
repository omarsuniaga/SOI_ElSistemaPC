import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  actualizarAplicacion,
  consultarVersionPublicada,
  hayVersionNueva,
  iniciarVigilanciaVersion,
  mostrarFranjaActualizacion,
} from '../appVersionWatcher.js'

describe('hayVersionNueva', () => {
  it('detecta un id distinto', () => {
    expect(hayVersionNueva('abc', 'xyz')).toBe(true)
  })
  it('no avisa si es igual, si falta el publicado o en dev', () => {
    expect(hayVersionNueva('abc', 'abc')).toBe(false)
    expect(hayVersionNueva('abc', null)).toBe(false)
    expect(hayVersionNueva('dev', 'xyz')).toBe(false)
  })
})

describe('consultarVersionPublicada', () => {
  const resp = (body, type = 'application/json', ok = true) => ({
    ok,
    headers: { get: () => type },
    json: async () => body,
  })

  it('devuelve el id publicado', async () => {
    expect(await consultarVersionPublicada(async () => resp({ id: 'v2' }))).toBe('v2')
  })
  it('ignora respuestas que no son JSON (el HTML de la app) o con error', async () => {
    expect(await consultarVersionPublicada(async () => resp({}, 'text/html'))).toBeNull()
    expect(await consultarVersionPublicada(async () => resp({}, 'application/json', false))).toBeNull()
    expect(await consultarVersionPublicada(async () => { throw new Error('offline') })).toBeNull()
  })
})

describe('mostrarFranjaActualizacion', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('muestra la franja una sola vez y llama a actualizar al tocarla', () => {
    const onActualizar = vi.fn()
    mostrarFranjaActualizacion({ onActualizar })
    expect(mostrarFranjaActualizacion({ onActualizar })).toBeNull()
    expect(document.querySelectorAll('#app-update-banner')).toHaveLength(1)
    expect(document.body.textContent).toContain('Toca para actualizar')
    document.querySelector('#app-update-banner button').click()
    expect(onActualizar).toHaveBeenCalledTimes(1)
  })
})

describe('actualizarAplicacion', () => {
  it('borra cachés y recarga', async () => {
    const borrar = vi.fn(async () => true)
    const reload = vi.fn()
    const win = {
      sessionStorage: { removeItem: vi.fn() },
      caches: { keys: async () => ['a', 'b'], delete: borrar },
      navigator: { serviceWorker: { getRegistrations: async () => [] } },
      location: { reload },
    }
    await actualizarAplicacion({ win })
    expect(borrar).toHaveBeenCalledTimes(2)
    expect(reload).toHaveBeenCalled()
  })
})

describe('iniciarVigilanciaVersion', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('en dev (sin __APP_BUILD_ID__ definido en producción) no hace nada', () => {
    const stop = iniciarVigilanciaVersion({ fetchFn: vi.fn() })
    expect(typeof stop).toBe('function')
    stop()
  })

  it('avisa cuando falla la carga de una vista (evento)', () => {
    globalThis.__APP_BUILD_ID__ = 'build-1'
    const stop = iniciarVigilanciaVersion({
      intervaloMs: 1e9,
      fetchFn: async () => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => ({ id: 'build-1' }) }),
    })
    window.dispatchEvent(new CustomEvent('app:chunk-load-failed'))
    expect(document.getElementById('app-update-banner')).not.toBeNull()
    stop()
    delete globalThis.__APP_BUILD_ID__
  })

  it('avisa cuando /version.json trae un id distinto', async () => {
    globalThis.__APP_BUILD_ID__ = 'build-1'
    const stop = iniciarVigilanciaVersion({
      intervaloMs: 1e9,
      fetchFn: async () => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => ({ id: 'build-2' }) }),
    })
    await new Promise((r) => setTimeout(r, 20))
    expect(document.getElementById('app-update-banner')).not.toBeNull()
    stop()
    delete globalThis.__APP_BUILD_ID__
  })
})
