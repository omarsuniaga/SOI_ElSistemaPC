import { supabase } from '../../lib/supabaseClient.js'
import { AppToast } from '../../shared/components/AppToast.js'
import { academicService } from '../../modules/academic-routes/services/academicService.js'
import { getMaestroLocal } from '../auth/maestroAuth.js'
import { escHTML, formatHora, capitalize, formatFechaPortal } from '../utils/portalUtils.js'
import {
  getMisClases,
  getHorariosClases,
  getSesionesResumen,
  getInscripcionesClases,
  getSalones,
  getEmergentesHoy,
} from '../services/maestroDataService.js'
import { obtenerRutasActivas } from '../../modules/planificacion/api/weeklyPlanAdapter.js'
import { openClaseAnalysisModal } from '../components/claseAnalysisModal.js'
import { openClaseEmergenteModal } from '../../modules/planificacion/components/claseEmergenteModal.js'
import { abrirMapaDeRutas } from '../components/teacherRouteMapPanel.js'
import { createClassAutoNavigation } from '../services/classAutoNavigation.js'
import { obtenerEstadosAsistenciaMaestro } from '../../modules/asistencias/api/asistenciasSupabase.js'
import {
  DIAS_VENTANA_PENDIENTES,
  TAMANO_PAGINA_PENDIENTES,
  construirListaPendientes,
  etiquetaAtraso,
  nombreCorto,
  pagina,
  restarDias,
  separarClasesPorRol,
  suplenciasPorCubrir,
} from '../services/hoyPendientesService.js'

// ─── Detección de clase en curso ───────────────────────────────

/**
 * Convierte "HH:MM" o "HH:MM:SS" a minutos desde medianoche.
 * @param {string} t
 * @returns {number}
 */
function _toMin(t) {
  const [h, m] = (t || '00:00').split(':').map(Number)
  return h * 60 + m
}

/**
 * Determina el estado temporal de una clase respecto a la hora actual.
 * @param {string} horaInicio  - "HH:MM"
 * @param {string} horaFin     - "HH:MM"
 * @param {number} ahoraMin    - minutos actuales desde medianoche
 * @returns {'en-curso' | 'proxima' | 'pasada' | 'futura'}
 */
function _estadoTemporal(horaInicio, horaFin, ahoraMin) {
  const inicio = _toMin(horaInicio)
  const fin    = _toMin(horaFin)
  if (ahoraMin >= inicio && ahoraMin < fin)   return 'en-curso'
  if (ahoraMin >= fin)                         return 'pasada'
  if (inicio - ahoraMin <= 15)                 return 'proxima'  // próximos 15 min
  return 'futura'
}

/**
 * Renderiza la vista Hoy: lista de clases del día actual ordenadas por hora.
 * @param {HTMLElement} container
 * @param {{ onClaseClick?: (claseId: string) => void }} options
 */
export async function renderHoyView(container, { onClaseClick } = {}) {
  container.innerHTML = `<div class="pm-loading"><div class="pm-spinner"></div></div>`

  const maestro = getMaestroLocal()
  if (!maestro) {
    container.innerHTML = `<p class="pm-empty">No hay sesión activa.</p>`
    return
  }

  const autoNavigation = createClassAutoNavigation({
    maestroId: maestro.id,
    container,
    isCurrent: () => getMaestroLocal()?.id === maestro.id
      && (!window.router?.currentRoute || window.router.currentRoute().split('?')[0] === 'hoy'),
    navigate: (claseId, fecha) => {
      if (typeof onClaseClick === 'function') onClaseClick(claseId, fecha)
      else window.router?.navigate(`asistencia?clase=${claseId}&fecha=${fecha}`)
    },
  })

  const hoy = new Date()
  const diaHoy = hoy.toLocaleDateString('es-ES', { weekday: 'long' }).toLowerCase()
  const yH = hoy.getFullYear()
  const mH = String(hoy.getMonth() + 1).padStart(2, '0')
  const dH = String(hoy.getDate()).padStart(2, '0')
  const fechaHoy = `${yH}-${mH}-${dH}`

  try {
    // 0 & 1. Obtener datos iniciales en paralelo
    const [emergentesHoy, misClases, rutasActivas] = await Promise.all([
      getEmergentesHoy(maestro.id, fechaHoy).catch(() => []),
      getMisClases().catch(() => []),
      obtenerRutasActivas(maestro.id).catch(() => []),
    ])

    if (emergentesHoy && emergentesHoy.length > 0) {
      container.innerHTML = _renderEmergentes(emergentesHoy, diaHoy, hoy)
      _bindEmergenteClicks(container, fechaHoy, maestro.id)
      autoNavigation.cancel()
      return
    }

    if (!misClases || misClases.length === 0) {
      container.innerHTML = `
        <div class="pm-hoy-empty-state">
          <div class="pm-hoy-empty-card">
            <div class="pm-hoy-empty-icon"><i class="bi bi-lightning-charge-fill"></i></div>
            <h2 class="pm-hoy-empty-title">No tienes clases registradas hoy</h2>
            <p class="pm-hoy-empty-text">Si vas a impartir una clase especial o de reemplazo, puedes crearla aquí mismo.</p>
            <button class="pm-btn pm-btn-primary pm-hoy-emergente-btn" id="btn-clase-emergente">
              <i class="bi bi-plus-circle me-1"></i> Clase emergente
            </button>
          </div>
        </div>
      `
      _bindEmptyStateEmergente(container, fechaHoy, maestro.id, [])
      autoNavigation.cancel()
      return
    }

    const claseIds = misClases.map((c) => c.id)
    const clasesMap = Object.fromEntries(misClases.map((c) => [c.id, c]))
    const rutaMap = Object.fromEntries((rutasActivas || []).map((ruta) => [String(ruta.group_id), ruta]))

    // 2, 3 & 4. Fechas de sesiones recientes y ejecución en paralelo del resto de datos
    const hace3Dias = new Date(hoy)
    hace3Dias.setDate(hace3Dias.getDate() - 3)
    const desde3d = `${hace3Dias.getFullYear()}-${String(hace3Dias.getMonth() + 1).padStart(2, '0')}-${String(hace3Dias.getDate()).padStart(2, '0')}`
    const ayer = new Date(hoy)
    ayer.setDate(ayer.getDate() - 1)
    const ayerStr = `${ayer.getFullYear()}-${String(ayer.getMonth() + 1).padStart(2, '0')}-${String(ayer.getDate()).padStart(2, '0')}`

    const titularIds = [...new Set(misClases
      .filter((c) => c.maestro_suplente_id && String(c.maestro_suplente_id) === String(maestro.id))
      .map((c) => c.maestro_principal_id || c.maestro_id)
      .filter(Boolean))]

    const [todosHorarios, sesionesHastaHoy, inscripciones, estadosPendientes, nombresTitulares] = await Promise.all([
      getHorariosClases(claseIds).catch(() => []),
      // Una sola consulta resumida sustituye los dos rangos solapados de sesiones.
      getSesionesResumen(maestro.id, desde3d, fechaHoy).catch(() => []),
      getInscripcionesClases(claseIds).catch(() => []),
      // Fuente canónica de pendientes (misma que Calendario y Admin). null = no disponible.
      obtenerEstadosAsistenciaMaestro(maestro.id, restarDias(fechaHoy, DIAS_VENTANA_PENDIENTES), fechaHoy)
        .catch((err) => {
          console.warn('[HoyView] RPC de pendientes no disponible; usando respaldo local.', err?.message)
          return null
        }),
      _cargarNombresMaestros(titularIds),
    ])

    const { suplencias } = separarClasesPorRol(misClases, maestro.id, nombresTitulares)
    const suplenciaMap = new Map(suplencias.map((c) => [c.id, c]))

    // Lista completa de pendientes (sin botón "Ver todos": se carga al hacer scroll).
    const listaPendientes = estadosPendientes
      ? construirListaPendientes(estadosPendientes, fechaHoy)
      : _pendientesRespaldo(sesionesHastaHoy, claseIds, clasesMap, ayerStr)

    const horarios = (todosHorarios || [])
      .filter((h) => h.dia?.toLowerCase() === diaHoy)
      .sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio))

    if (!horarios || horarios.length === 0) {
      container.innerHTML = `
        <div style="padding: 1rem 1rem 2rem;">
          <h2 class="pm-date-header">${capitalize(diaHoy)} ${formatFechaPortal(hoy)}</h2>
          <div class="pm-hoy-empty-state">
            <div class="pm-hoy-empty-card">
              <div class="pm-hoy-empty-icon"><i class="bi bi-lightning-charge-fill"></i></div>
              <h2 class="pm-hoy-empty-title">No tienes clases programadas hoy</h2>
              <p class="pm-hoy-empty-text">Si vas a dar una clase especial, abre la clase emergente desde aquí.</p>
              <button class="pm-btn pm-btn-primary pm-hoy-emergente-btn" id="btn-clase-emergente">
                <i class="bi bi-plus-circle me-1"></i> Clase emergente
              </button>
            </div>
          </div>
          <div class="pm-hoy-pendientes-slot"></div>
        </div>
      `
      _montarListaPendientes(container, listaPendientes, maestro.id)
      _bindEmptyStateEmergente(container, fechaHoy, maestro.id, misClases)
      autoNavigation.cancel()
      return
    }

    const sesionesHoy = (sesionesHastaHoy || []).filter(
      (s) => s.fecha === fechaHoy && claseIds.includes(s.clase_id),
    )
    const sesionesRegistradas = sesionesHoy.filter((s) => {
      const tieneAsistencia = Array.isArray(s.asistencia) && s.asistencia.length > 0
      const tieneContenido = typeof s.contenido === 'string' && s.contenido.trim().length > 0
      return tieneAsistencia || (s.borrador === false && tieneContenido)
    })

    const registradasHoy = new Set(sesionesRegistradas.map((s) => s.clase_id))

    const alumnosPorClase = {}
    for (const insc of inscripciones || []) {
      if (insc.clase_id) {
        alumnosPorClase[insc.clase_id] = (alumnosPorClase[insc.clase_id] || 0) + 1
      }
    }

    // 5. Obtener salones (con cache)
    const salonIds = [...new Set(horarios.map((h) => h.salon_id).filter(Boolean))]
    const salonesData = salonIds.length > 0 ? await getSalones(salonIds) : []
    const salonMap = Object.fromEntries(salonesData.map((s) => [s.id, s.nombre]))

    // 6. Calcular hora actual en minutos para detectar clases en curso
    const ahoraMin = hoy.getHours() * 60 + hoy.getMinutes()
    let claseEnCursoId = null   // primera clase en curso no registrada → auto-nav
    let claseEnCursoRegistradaId = null  // en curso pero ya registrada → solo badge

    // 6. Renderizar — tarjetas propias y de suplencia por separado
    const renderCard = (h) => {
        const clase = clasesMap[h.clase_id]
        const suplencia = suplenciaMap.get(clase.id) || null
        const registrada = registradasHoy.has(clase.id)
        const totalAlumnos = alumnosPorClase[clase.id] || 0
        const temporal = _estadoTemporal(h.hora_inicio, h.hora_fin, ahoraMin)
        const ruta = rutaMap[String(clase.id)] || null

        // Rastrear clase en curso (solo propias: no auto-navegar a la clase de otro)
        if (temporal === 'en-curso' && !suplencia) {
          if (!registrada && !claseEnCursoId)          claseEnCursoId = clase.id
          if (registrada && !claseEnCursoRegistradaId) claseEnCursoRegistradaId = clase.id
        }

        // Badge de registro
        const registradaBadge = registrada
          ? `<span class="pm-badge pm-badge-success"><i class="bi bi-check-circle-fill me-1"></i>Registrada</span>`
          : `<span class="pm-badge pm-badge-danger">Sin registrar</span>`

        // Badge de estado temporal
        const temporalBadge = temporal === 'en-curso'
          ? `<span class="pm-badge pm-badge-en-curso"><i class="bi bi-circle-fill pm-pulse-dot me-1"></i>En curso</span>`
          : temporal === 'proxima'
            ? `<span class="pm-badge pm-badge-proxima"><i class="bi bi-clock me-1"></i>Próximamente</span>`
            : ''

        const suplenciaBadge = suplencia
          ? `<span class="pm-badge pm-badge-suplencia" title="No es tu clase: la cubres como suplente"><i class="bi bi-arrow-repeat me-1"></i>Suplente de ${escHTML(nombreCorto(suplencia.titularNombre))}</span>`
          : ''

        const estadoClass = [
          suplencia ? 'pm-clase-suplencia' : '',
          registrada ? 'registrada' : 'sin-registrar',
          temporal === 'en-curso' ? 'pm-clase-en-curso' : '',
          temporal === 'proxima'  ? 'pm-clase-proxima'  : '',
          temporal === 'pasada'   ? 'pm-clase-pasada'   : '',
        ].filter(Boolean).join(' ')

        return `
        <div class="pm-clase-card ${estadoClass}" data-clase-id="${clase.id}">
          <div class="d-flex justify-content-between align-items-start mb-2">
            <div class="pm-clase-nombre">${escHTML(clase.nombre)}</div>
            <div class="d-flex flex-wrap gap-1 justify-content-end align-items-start">
              ${suplenciaBadge}
              ${temporalBadge}
              ${registradaBadge}
              <button class="pm-analisis-btn" data-clase-id="${clase.id}" title="Analizar" aria-label="Analizar clase">
                <i class="bi bi-graph-up"></i>
              </button>
              <button class="pm-mapa-btn" data-clase-id="${clase.id}" title="Mapa de rutas" aria-label="Mapa de rutas de la clase">
                <i class="bi bi-signpost-2-fill"></i>
              </button>
            </div>
          </div>
          <div class="pm-clase-meta">
            <div class="meta-item"><i class="bi bi-clock"></i> ${
              clase.tipo_clase === 'rotativa'
                ? 'Turnos individuales'
                : `${formatHora(h.hora_inicio)} – ${formatHora(h.hora_fin)}`
            }</div>
            <div class="meta-item"><i class="bi bi-music-note-beamed"></i> ${escHTML(clase.instrumento || '—')}</div>
            <div class="meta-item"><i class="bi bi-people"></i> ${totalAlumnos} alumnos</div>
            ${h.salon_id ? `<div class="meta-item"><i class="bi bi-geo-alt"></i> ${escHTML(salonMap[h.salon_id] || 'Salón')}</div>` : ''}
          </div>
          ${
            ruta
              ? `<div class="pm-badge pm-badge-info mt-2"><i class="bi bi-diagram-3 me-1"></i>ACM Semana ${ruta.current_week || 1}</div>`
              : ''
          }
        </div>
      `
    }

    const horariosPropios = horarios.filter((h) => clasesMap[h.clase_id] && !suplenciaMap.has(h.clase_id))
    const horariosSuplencia = horarios.filter((h) => suplenciaMap.has(h.clase_id))
    const listHTML = horariosPropios.map(renderCard).join('')
    const suplenciaHTML = horariosSuplencia.map(renderCard).join('')

    const porCubrir = suplenciasPorCubrir(
      horariosSuplencia.map((h) => ({ clase: suplenciaMap.get(h.clase_id), horario: h })),
      registradasHoy,
      ahoraMin,
    )

    const porCubrirHTML = porCubrir.length
      ? `
      <div class="pm-por-cubrir">
        <div class="pm-por-cubrir-header"><i class="bi bi-exclamation-triangle-fill"></i>
          <span>Por cubrir hoy: el titular no ha registrado</span></div>
        ${porCubrir.map(({ clase, horario }) => `
          <button class="pm-pendiente-item" data-clase-id="${clase.id}" data-fecha="${fechaHoy}">
            <div class="pm-pendiente-info">
              <span class="pm-pendiente-nombre">${escHTML(clase.nombre)}</span>
              <span class="pm-pendiente-fecha">${formatHora(horario.hora_inicio)} · Suplente de ${escHTML(nombreCorto(clase.titularNombre))}</span>
            </div>
            <span class="pm-pendiente-cta">Cubrir <i class="bi bi-arrow-right"></i></span>
          </button>`).join('')}
      </div>`
      : ''

    container.innerHTML = `
      <div style="padding: 1rem 1rem 2rem;">
        <h2 class="pm-date-header">${capitalize(diaHoy)} ${formatFechaPortal(hoy)}</h2>
        ${porCubrirHTML}
        <div class="pm-clases-container">
          ${listHTML || '<p class="pm-empty">Hoy no tienes clases propias.</p>'}
        </div>
        ${suplenciaHTML ? `
        <details class="pm-suplencias-section">
          <summary><i class="bi bi-arrow-repeat me-1"></i>Clases que cubro como suplente (${horariosSuplencia.length})</summary>
          <p class="pm-suplencias-help">No son tus clases. Entra solo si te toca cubrir al titular.</p>
          <div class="pm-clases-container">${suplenciaHTML}</div>
        </details>` : ''}
        <div class="pm-hoy-pendientes-slot"></div>
      </div>
    `

    _montarListaPendientes(container, listaPendientes, maestro.id)

    // Clicks en "por cubrir"
    container.querySelectorAll('.pm-por-cubrir .pm-pendiente-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (window.router) window.router.navigate(`asistencia?clase=${btn.dataset.claseId}&fecha=${btn.dataset.fecha}`)
      })
    })

    // 6. Eventos de click en cada clase
    container.querySelectorAll('.pm-clase-card').forEach((card) => {
      // Botón de análisis (no navega)
      const analisisBtn = card.querySelector('.pm-analisis-btn')
      if (analisisBtn) {
        analisisBtn.addEventListener('click', (e) => {
          e.stopPropagation()
          e.preventDefault()
          const claseId = analisisBtn.dataset.claseId
          console.log('[HoyView] Abriendo análisis para clase:', claseId)
          openClaseAnalysisModal(claseId, fechaHoy)
        })
      } else {
        console.warn('[HoyView] No se encontró botón de análisis en card')
      }

      // Botón de mapa de rutas (no navega)
      const mapaBtn = card.querySelector('.pm-mapa-btn')
      if (mapaBtn) {
        mapaBtn.addEventListener('click', (e) => {
          e.stopPropagation()
          e.preventDefault()
          const claseId = mapaBtn.dataset.claseId
          abrirMapaDeRutas(claseId, maestro, fechaHoy)
        })
      }

      // Click normal en la card (navega)
      card.addEventListener('click', async () => {
        // Prevent double-click while loading
        if (card.classList.contains('pm-card-loading')) return
        card.classList.add('pm-card-loading')

        const claseId = card.dataset.claseId

        try {
          // Generar snapshot de planificación antes de entrar
          void academicService.createSnapshotFromPlan(claseId, fechaHoy, maestro.id).catch(console.error)
        } catch (err) {
          console.error('Error generando snapshot:', err)
          // Continuamos aunque falle el snapshot para no bloquear el flujo
        }

        // Reset loading state before navigating so cached view shows normal cards
        card.classList.remove('pm-card-loading')
        if (typeof onClaseClick === 'function') {
          onClaseClick(claseId, fechaHoy)
        } else if (window.router?.navigate) {
          window.router.navigate('asistencia?clase=' + claseId + '&fecha=' + fechaHoy)
        }
      })
    })
    // 7. Scroll a clase en curso + auto-navegación si no está registrada
    const enCursoId = claseEnCursoId || claseEnCursoRegistradaId
    if (enCursoId) {
      // Scroll suave a la tarjeta activa
      requestAnimationFrame(() => {
        const card = container.querySelector(`[data-clase-id="${enCursoId}"]`)
        if (card && typeof card.scrollIntoView === 'function') {
          card.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      })

    }
    // La preferencia y el ciclo de vida se resuelven fuera de la vista.
    autoNavigation.schedule(claseEnCursoId, fechaHoy)

  } catch (err) {
    autoNavigation.cancel()
    container.innerHTML = `<p class="pm-empty" style="color:var(--pm-danger)">Error al cargar clases: ${escHTML(err.message)}</p>`
  }
}

// ─── Hoy y pendientes: helpers ─────────────────────────────────

/** id → nombre_completo de los maestros indicados (titulares de mis suplencias). */
async function _cargarNombresMaestros(ids) {
  const mapa = new Map()
  if (!ids || ids.length === 0) return mapa
  try {
    const { data, error } = await supabase.from('maestros').select('id, nombre_completo').in('id', ids)
    if (error) throw error
    for (const m of data || []) mapa.set(String(m.id), m.nombre_completo)
  } catch (err) {
    console.warn('[HoyView] No se pudieron cargar los nombres de los titulares:', err?.message)
  }
  return mapa
}

/**
 * Respaldo si la RPC canónica no responde: sesiones abiertas sin registrar de
 * los últimos días (comportamiento anterior de la vista).
 */
function _pendientesRespaldo(sesiones, claseIds, clasesMap, ayerStr) {
  return (sesiones || [])
    .filter((s) => {
      if (s.fecha > ayerStr || !claseIds.includes(s.clase_id)) return false
      const tieneAsistencia = Array.isArray(s.asistencia) && s.asistencia.length > 0
      const tieneContenido = typeof s.contenido === 'string' && s.contenido.trim().length > 0
      return !tieneAsistencia && !(s.borrador === false && tieneContenido)
    })
    .map((s) => ({
      clase_id: s.clase_id,
      clase_nombre: clasesMap[s.clase_id]?.nombre || 'Clase',
      fecha: s.fecha,
      hora_inicio: null,
      estado: 'pendiente',
      dias_atraso: null,
    }))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : -1))
}

function _pendienteItemHTML(p) {
  const fechaTxt = p.fecha ? formatFechaPortal(new Date(`${p.fecha}T12:00:00`)) : '—'
  const atraso = Number.isFinite(p.dias_atraso) ? etiquetaAtraso(p.dias_atraso) : ''
  const hora = p.hora_inicio ? ` · ${formatHora(p.hora_inicio)}` : ''
  return `
    <button class="pm-pendiente-item ${p.estado === 'vencida' ? 'pm-pendiente-vencida' : ''}" data-clase-id="${p.clase_id}" data-fecha="${p.fecha}">
      <div class="pm-pendiente-info">
        <span class="pm-pendiente-nombre">${escHTML(p.clase_nombre || 'Clase')}</span>
        <span class="pm-pendiente-fecha">${escHTML(fechaTxt)}${hora}${atraso ? ` · ${atraso}` : ''}</span>
      </div>
      <span class="pm-pendiente-cta">Registrar <i class="bi bi-arrow-right"></i></span>
    </button>`
}

/**
 * Monta la lista de pendientes en `.pm-hoy-pendientes-slot`: una sola lista,
 * de la fecha más reciente a la más antigua, que se va cargando sola al
 * hacer scroll (sin botón "Ver todos").
 */
function _montarListaPendientes(container, lista, maestroId) {
  const slot = container.querySelector('.pm-hoy-pendientes-slot')
  if (!slot) return
  if (!lista || lista.length === 0) {
    slot.innerHTML = `<div class="pm-pendientes-ok"><i class="bi bi-check2-circle me-1"></i>Estás al día: no tienes clases pendientes de registrar.</div>`
    return
  }
  slot.innerHTML = `
    <section class="pm-pendientes-banner" aria-label="Clases pendientes de registrar">
      <div class="pm-pendientes-header">
        <i class="bi bi-clipboard-x-fill"></i>
        <span>${lista.length === 1 ? '1 clase pendiente de registrar' : `${lista.length} clases pendientes de registrar`}</span>
      </div>
      <div class="pm-pendientes-list"></div>
      <div class="pm-pendientes-sentinel" aria-hidden="true"></div>
    </section>`

  const listEl = slot.querySelector('.pm-pendientes-list')
  const sentinel = slot.querySelector('.pm-pendientes-sentinel')
  let numeroPagina = 0

  const cargarSiguiente = () => {
    const items = pagina(lista, numeroPagina, TAMANO_PAGINA_PENDIENTES)
    if (items.length === 0) return false
    listEl.insertAdjacentHTML('beforeend', items.map(_pendienteItemHTML).join(''))
    numeroPagina += 1
    return numeroPagina * TAMANO_PAGINA_PENDIENTES < lista.length
  }

  let hayMas = cargarSiguiente()
  if (hayMas && typeof IntersectionObserver === 'function') {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      hayMas = cargarSiguiente()
      if (!hayMas) observer.disconnect()
    }, { rootMargin: '200px' })
    observer.observe(sentinel)
  } else if (hayMas) {
    // Entornos sin IntersectionObserver: se muestra todo de una vez.
    while (cargarSiguiente()) { /* cargar todo */ }
  }

  // Delegación: sirve también para los ítems que se cargan después.
  listEl.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.pm-pendiente-item')
    if (!btn) return
    const { claseId, fecha } = btn.dataset
    try {
      await academicService.createSnapshotFromPlan(claseId, fecha, maestroId)
    } catch (_) {
      /* no bloqueamos */
    }
    if (window.router) window.router.navigate(`asistencia?clase=${claseId}&fecha=${fecha}`)
  })
}

if (!document.getElementById('pm-hoy-suplencias-styles')) {
  const st = document.createElement('style')
  st.id = 'pm-hoy-suplencias-styles'
  st.textContent = `
    .pm-clase-card.pm-clase-suplencia {
      border-left: 4px solid #0ea5e9; background: rgba(14, 165, 233, 0.06);
    }
    .pm-badge-suplencia { background: rgba(14,165,233,0.15) !important; color: #0369a1 !important; border-color: rgba(14,165,233,0.35) !important; }
    .pm-suplencias-section { margin-top: 1.25rem; border: 1px dashed rgba(14,165,233,0.45); border-radius: 12px; padding: 0.5rem 0.75rem; }
    .pm-suplencias-section > summary { cursor: pointer; font-weight: 700; color: #0369a1; padding: 0.35rem 0; }
    .pm-suplencias-help { font-size: 0.8rem; color: var(--pm-text-muted, #6b7280); margin: 0.25rem 0 0.5rem; }
    .pm-por-cubrir { border: 2px solid #0ea5e9; border-radius: 12px; padding: 0.75rem; margin-bottom: 1rem; background: rgba(14,165,233,0.08); }
    .pm-por-cubrir-header { display: flex; gap: 0.5rem; align-items: center; font-weight: 700; color: #0369a1; margin-bottom: 0.5rem; }
    .pm-hoy-pendientes-slot { margin-top: 1.25rem; }
    .pm-pendiente-item.pm-pendiente-vencida .pm-pendiente-fecha { color: var(--pm-danger, #dc2626); }
    .pm-pendientes-ok { font-size: 0.85rem; color: var(--pm-success, #16a34a); padding: 0.5rem 0; }
    .pm-pendientes-sentinel { height: 1px; }
  `
  document.head.appendChild(st)
}

// ─── Mapa de rutas del maestro (por clase) ────────────────────────
// Ver src/portal-maestros/components/teacherRouteMapPanel.js — compartido
// con asistenciaView.js (mismo mapa SVG, mismo picker, mismo modal de
// calificación).

if (!document.getElementById('pm-mapa-btn-styles')) {
  const s = document.createElement('style')
  s.id = 'pm-mapa-btn-styles'
  s.textContent = `
    .pm-mapa-btn {
      background: transparent; border: 2px solid var(--pm-border, #d1d5db); border-radius: 8px;
      padding: 0.5rem 0.7rem; min-width: 32px; height: 32px; font-size: 1rem;
      color: var(--pm-text-muted, #6b7280); cursor: pointer; transition: all 0.2s ease;
      display: flex; align-items: center; justify-content: center; flex-shrink: 0; z-index: 10;
    }
    .pm-mapa-btn:hover {
      background: var(--pm-primary, #3b82f6); color: white; border-color: var(--pm-primary, #3b82f6);
      transform: translateY(-2px); box-shadow: 0 4px 12px rgba(59, 130, 246, 0.3);
    }
  `
  document.head.appendChild(s)
}

// ─── Render de clases emergentes ────────────────────────────────

/**
 * Renderiza las tarjetas de clases emergentes en lugar de las programadas.
 * @param {Array} emergentes  - Lista de registros de clases_emergentes
 * @param {string} diaHoy     - Día de la semana en lowercase
 * @param {Date} hoy          - Fecha actual
 * @returns {string} HTML
 */
function _renderEmergentes(emergentes, diaHoy, hoy) {
  const listHTML = emergentes
    .map((eme) => {
      const horaInicio = eme.hora_inicio ? eme.hora_inicio.slice(0, 5) : '—'
      const horaFin = eme.hora_fin ? eme.hora_fin.slice(0, 5) : '—'
      const horario = `${horaInicio} – ${horaFin}`
      const motivoText = eme.motivo || ''
      const contenido = eme.contenido || eme.observaciones || ''
      const motivoClass = _motivoClass(eme.motivo)

      return `
      <div class="pm-clase-card pm-emergente-card" data-eme-id="${eme.id}">
        <div class="d-flex justify-content-between align-items-start mb-2">
          <div class="pm-clase-nombre">${escHTML(eme.nombre_clase)}</div>
          <span class="pm-badge pm-badge-warning">
            <i class="bi bi-exclamation-triangle-fill me-1"></i>Emergente
          </span>
        </div>
        ${motivoText ? `<div class="pm-eme-motivo ${motivoClass}">${escHTML(motivoText)}</div>` : ''}
        <div class="pm-clase-meta">
          <div class="meta-item"><i class="bi bi-clock"></i> ${horario}</div>
          ${contenido ? `<div class="meta-item"><i class="bi bi-chat-text"></i> ${escHTML(contenido)}</div>` : ''}
        </div>
      </div>
    `
    })
    .join('')

  return `
    <div style="padding: 1rem 1rem 2rem;">
      <h2 class="pm-date-header">${capitalize(diaHoy)} ${formatFechaPortal(hoy)}</h2>
      <p class="pm-eme-subtitle">
        <i class="bi bi-exclamation-triangle-fill"></i>
        Clase emergente registrada — reemplaza sus clases programadas de hoy
      </p>
      <div class="pm-clases-container">
        ${listHTML}
      </div>
    </div>
  `
}

function _motivoClass(motivo) {
  const map = {
    suplencia: 'pm-eme-motivo-suplencia',
    eventual: 'pm-eme-motivo-eventual',
    reforzamiento: 'pm-eme-motivo-reforzamiento',
    otro: 'pm-eme-motivo-otro',
  }
  return map[motivo] || 'pm-eme-motivo-otro'
}

function _bindEmergenteClicks(container, fechaHoy, maestroId) {
  container.querySelectorAll('.pm-emergente-card').forEach((card) => {
    card.addEventListener('click', () => {
      if (card.classList.contains('pm-card-loading')) return
      card.classList.add('pm-card-loading')
      if (window.router) {
        window.router.navigate(`clase-emergente?fecha=${fechaHoy}`)
      }
      card.classList.remove('pm-card-loading')
    })
  })
}

function _bindEmptyStateEmergente(container, fechaHoy, maestroId, clases) {
  container.querySelector('#btn-clase-emergente')?.addEventListener('click', async () => {
    let alumnos = []
    try {
      const claseIds = (clases || []).map((c) => c.id)
      if (claseIds.length > 0) {
        const inscripciones = await getInscripcionesClases(claseIds)
        const alumnoClasesMap = {}
        inscripciones.forEach((i) => {
          if (!i.alumnos) return
          if (!alumnoClasesMap[i.alumno_id]) alumnoClasesMap[i.alumno_id] = []
          const clase = clases.find((c) => c.id === i.clase_id)
          if (clase) alumnoClasesMap[i.alumno_id].push(clase.nombre)
        })
        const seen = new Set()
        alumnos = inscripciones
          .map((i) => i.alumnos)
          .filter(Boolean)
          .filter((a) => {
            if (seen.has(a.id)) return false
            seen.add(a.id)
            return true
          })
          .map((a) => ({
            ...a,
            clase_nombres: alumnoClasesMap[a.id] || [],
          }))
      }
    } catch (err) {
      console.warn('[HoyView] No se pudieron cargar alumnos para clase emergente:', err)
    }

    openClaseEmergenteModal({
      fecha: fechaHoy,
      clases: clases || [],
      alumnos,
      maestroId,
      onSave: async (datos) => {
        const { data, error } = await supabase
          .from('sesiones_clase')
          .insert([datos])
          .select()
          .single()

        if (error) throw error

        AppToast.success('Clase emergente creada. Proceda a registrar la asistencia.')
        window.location.hash = `#/asistencia?sesion=${data.id}&fecha=${datos.fecha}`
      },
    })
  })
}

// ─── Estilos pendientes recientes ─────────────────────────────
if (!document.getElementById('pm-hoy-pendientes-styles')) {
  const s = document.createElement('style')
  s.id = 'pm-hoy-pendientes-styles'

  // Emergente badge reutiliza badge existente, solo agregamos warning si no existe
  if (!document.getElementById('pm-badge-warning-style')) {
    const bw = document.createElement('style')
    bw.id = 'pm-badge-warning-style'
    bw.textContent = `
        .pm-badge-warning {
          background: rgba(245,158,11,0.15);
          color: #d97706;
          border: 1px solid rgba(245,158,11,0.3);
        }
      `
    document.head.appendChild(bw)
  }
  s.textContent = `
    .pm-pendientes-banner {
      background: rgba(239,68,68,0.08);
      border: 1px solid rgba(239,68,68,0.25);
      border-radius: 12px;
      padding: 0.75rem 1rem;
      margin-bottom: 1rem;
    }
    .pm-pendientes-header {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.82rem;
      font-weight: 700;
      color: var(--pm-danger, #ef4444);
      margin-bottom: 0.6rem;
    }
    .pm-pendientes-list {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .pm-pendiente-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: var(--pm-surface);
      border: 1px solid rgba(239,68,68,0.15);
      border-radius: 8px;
      padding: 0.5rem 0.75rem;
      cursor: pointer;
      width: 100%;
      text-align: left;
      transition: background 0.15s, border-color 0.15s;
      gap: 0.5rem;
    }
    .pm-pendiente-item:hover {
      background: rgba(239,68,68,0.06);
      border-color: rgba(239,68,68,0.35);
    }
    .pm-pendiente-info {
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
    }
    .pm-pendiente-nombre {
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--pm-text);
    }
    .pm-pendiente-fecha {
      font-size: 0.72rem;
      color: var(--pm-text-muted);
    }
    .pm-pendiente-cta {
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--pm-danger, #ef4444);
      white-space: nowrap;
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }

    /* ── Emergente card ──────────────────────────── */
    .pm-emergente-card {
      border: 2px solid rgba(245,158,11,0.4) !important;
      background: linear-gradient(135deg, rgba(245,158,11,0.06) 0%, rgba(245,158,11,0.02) 100%) !important;
      cursor: pointer;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .pm-emergente-card:hover {
      border-color: rgba(245,158,11,0.7) !important;
      box-shadow: 0 2px 12px rgba(245,158,11,0.15);
    }
    .pm-eme-subtitle {
      font-size: 0.82rem;
      color: #d97706;
      margin-bottom: 1rem;
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .pm-eme-motivo {
      font-size: 0.75rem;
      padding: 0.2rem 0.5rem;
      border-radius: 6px;
      margin-bottom: 0.5rem;
      display: inline-block;
    }
    .pm-eme-motivo-suplencia     { background: rgba(59,130,246,0.1); color: #2563eb; }
    .pm-eme-motivo-eventual      { background: rgba(14,165,233,0.1); color: #0369a1; }
    .pm-eme-motivo-reforzamiento { background: rgba(16,185,129,0.1); color: #059669; }
    .pm-eme-motivo-otro          { background: rgba(245,158,11,0.1); color: #d97706; }

    /* ── Botón de análisis ──────────────────────────── */
    .pm-analisis-btn {
      background: transparent;
      border: 2px solid var(--pm-border, #d1d5db);
      border-radius: 8px;
      padding: 0.5rem 0.7rem;
      min-width: 32px;
      height: 32px;
      font-size: 1rem;
      color: var(--pm-text-muted, #6b7280);
      cursor: pointer;
      transition: all 0.2s ease;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      z-index: 10;
      flex-shrink: 0;
      pointer-events: auto !important;
    }
    .pm-analisis-btn:hover {
      background: var(--pm-primary, #3b82f6);
      color: white;
      border-color: var(--pm-primary, #3b82f6);
      transform: translateY(-2px);
      box-shadow: 0 4px 12px rgba(59, 130, 246, 0.3);
    }
    .pm-analisis-btn:active {
      transform: scale(0.95);
    }
    .pm-analisis-btn:focus {
      outline: 2px solid var(--pm-primary, #3b82f6);
      outline-offset: 2px;
    }

    /* ── Estado temporal de clases ──────────────────── */
    .pm-clase-en-curso {
      border: 2px solid var(--pm-primary, #3b82f6) !important;
      box-shadow: 0 0 0 3px rgba(59,130,246,0.15);
      position: relative;
    }
    .pm-clase-proxima {
      border-left: 3px solid var(--pm-warning, #f59e0b) !important;
    }
    .pm-clase-pasada {
      opacity: 0.55;
    }

    /* Badge en curso */
    .pm-badge-en-curso {
      background: rgba(59,130,246,0.15);
      color: var(--pm-primary, #3b82f6);
      border: 1px solid rgba(59,130,246,0.35);
    }
    .pm-badge-proxima {
      background: rgba(245,158,11,0.12);
      color: #d97706;
      border: 1px solid rgba(245,158,11,0.3);
    }

    /* Punto pulsante dentro del badge "En curso" */
    .pm-pulse-dot {
      font-size: 0.5rem;
      animation: pm-pulse 1.2s ease-in-out infinite;
    }
    @keyframes pm-pulse {
      0%, 100% { opacity: 1; transform: scale(1);   }
      50%       { opacity: 0.4; transform: scale(0.75); }
    }

    /* ── Banner de auto-navegación ──────────────────── */
    #pm-hoy-autonav-banner {
      position: fixed;
      bottom: 80px;
      left: 50%;
      transform: translateX(-50%);
      background: var(--pm-surface, #fff);
      border: 1.5px solid var(--pm-primary, #3b82f6);
      border-radius: 16px;
      padding: 0.75rem 1.25rem;
      box-shadow: 0 8px 32px rgba(0,0,0,0.18);
      z-index: 9000;
      animation: pm-slide-up 0.3s ease;
      min-width: 280px;
      max-width: 90vw;
    }
    @keyframes pm-slide-up {
      from { opacity: 0; transform: translateX(-50%) translateY(16px); }
      to   { opacity: 1; transform: translateX(-50%) translateY(0); }
    }
    .pm-autonav-content {
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }
    .pm-autonav-icon {
      font-size: 1.2rem;
      color: var(--pm-primary, #3b82f6);
      flex-shrink: 0;
    }
    .pm-autonav-msg {
      flex: 1;
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--pm-text);
    }
    .pm-autonav-count {
      font-size: 1.1rem;
      font-weight: 700;
      color: var(--pm-primary, #3b82f6);
      min-width: 1.2rem;
      text-align: center;
    }
    .pm-autonav-cancel {
      background: none;
      border: 1px solid var(--pm-border);
      border-radius: 8px;
      padding: 0.25rem 0.6rem;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--pm-text-muted);
      cursor: pointer;
      flex-shrink: 0;
    }
    .pm-autonav-cancel:hover {
      background: var(--pm-surface-2);
      color: var(--pm-text);
    }

    .pm-hoy-empty-state {
      min-height: 55vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 2rem 1rem;
    }
    .pm-hoy-empty-card {
      width: min(100%, 560px);
      text-align: center;
      background: var(--pm-surface);
      border: 1px solid var(--pm-border);
      border-radius: 24px;
      padding: 2rem 1.5rem;
      box-shadow: 0 20px 60px rgba(0,0,0,0.08);
    }
    .pm-hoy-empty-icon {
      width: 72px;
      height: 72px;
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 1rem;
      background: rgba(245,158,11,0.12);
      color: var(--pm-warning, #f59e0b);
      font-size: 2rem;
    }
    .pm-hoy-empty-title {
      margin: 0 0 0.5rem;
      font-size: 1.2rem;
      font-weight: 700;
      color: var(--pm-text);
    }
    .pm-hoy-empty-text {
      margin: 0 auto 1.25rem;
      max-width: 42ch;
      color: var(--pm-text-muted);
      font-size: 0.95rem;
      line-height: 1.5;
    }
    .pm-hoy-emergente-btn {
      min-width: 220px;
      padding: 0.85rem 1.25rem;
      border-radius: 999px;
      box-shadow: 0 12px 30px rgba(59,130,246,0.22);
    }
  `
  document.head.appendChild(s)
}
