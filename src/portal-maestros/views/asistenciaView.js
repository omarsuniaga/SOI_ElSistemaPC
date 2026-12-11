import { saveObservation } from '../services/autoDraftService.js'
import { getSessionObservations } from '../services/sessionObservationsApi.js'
import { renderSignedSessionObservations } from '../../shared/components/signedSessionObservations.js'
import { obtenerAfectacionesVigentes } from '../../modules/actividades-institucionales/api/actividadesInstitucionalesApi.js'
import { supabase } from '../../lib/supabaseClient.js'
import { getMaestroLocal } from '../auth/maestroAuth.js'
import { escHTML } from '../utils/portalUtils.js'
import { announce } from '../utils/a11yUtils.js'
import { enqueue, getQueueCount } from '../services/offlineQueue.js'
import { createSyncQueueBadge } from '../components/SyncQueueBadge.js'
import { abrirMapaDeRutas } from '../components/teacherRouteMapPanel.js'
import { openTeacherRouteBuilder } from '../components/TeacherRouteBuilder.js'
import { abrirModalMapaDeCalor } from './planificacionView.js'

import {
  improveText,
} from '../services/groqService.js'
import { createEvaluationDrawer } from '../components/EvaluationDrawer.js'
import { createImproveTextModal } from '../components/improveTextModal.js'
import { createGenerarInformeModal } from '../components/improveTextModal.js'
import {
  getMisClases,
  getHorariosClases,
  getInscripcionesClases,
  getSalones,
  getRutasMaestro,
  invalidateClasesCache,
} from '../services/maestroDataService.js'
import { AsistenciaTour } from '../components/AsistenciaTour.js'
import { AppToast } from '../../shared/components/AppToast.js'
import { invalidateView as navInvalidateView, invalidateCalendarioViews } from '../services/navigationHooks.js'
import { eliminarSesion } from '../../modules/planificacion/api/sesionesSupabase.js'
import { createStudentProgressPanel } from '../components/studentProgressPanel.js'
import { createSessionSummaryPanel } from '../components/SessionSummaryPanel.js'
import { consumeRutaTema } from '../services/rutaTopicStore.js'
import {
  guardarJustificacion,
  actualizarJustificacion,
  obtenerJustificacion,
  eliminarJustificacion,
  eliminarJustificacionRegistro,
  deleteEvidencia,
} from '../services/justificacionService.js'
import { construirJustificaciones, aplicarJustificadosDeAsistencias, justificacionesPorActividad } from '../services/justificacionesAdm.js'
import { registrarAsistenciaBulk, getValoracionesSesion, guardarValoracionesSesion } from '../../modules/asistencias/api/asistenciasApi.js'
import { createAsyncMutex } from '../../shared/utils/asyncMutex.js'
import { reviewLessonObservation } from '../services/lessonReviewService.js'
import { createLessonReviewPanel } from '../components/LessonReviewPanel.js'
import { createBitacoraPanel } from '../components/attendance/BitacoraPanel.js'
import { isLessonPresent, attendanceSignature } from '../utils/lessonReview.js'
import { linkProgresosToObjetivos } from '../services/progressAggregatorService.js'

/**
 * Wraps an async function with consistent error handling.
 * Logs to console and shows AppToast on failure.
 * Returns null on error instead of throwing.
 */
async function safeAsync(fn, { onError, silent = false } = {}) {
  try {
    return await fn()
  } catch (err) {
    console.error('[safeAsync]', err)
    if (onError) {
      onError(err)
    } else if (!silent) {
      if (typeof AppToast !== 'undefined' && AppToast) {
        AppToast.error('Error inesperado: ' + (err.message || err))
      }
    }
    return null
  }
}
import { fetchInsights } from '../services/progressInsightService.js'
import { proposeCurriculum } from '../services/groqService.js'
import { createCurriculumProposalPanel } from '../components/CurriculumProposalPanel.js'
import { adoptarPropuesta } from '../../modules/planificacion/api/curriculoApi.js'
import { fetchNotificaciones } from '../services/notificationService.js'
import {
  inferirTipoClase,
  generarReporteTexto,
  abrirEnlaceConLimite,
} from '../utils/asistenciaHelpers.js'
import { createAttendanceHeader } from '../components/attendance/AttendanceHeader.js'
import { createRouteTopicAutoInjector } from '../components/attendance/RouteTopicAutoInjector.js'
import { createPlanificationCard } from '../components/attendance/PlanificationCard.js'
import { createDslSection } from '../components/attendance/DslSection.js'
import {
  createContentAutosaver,
  contentStatusLabel,
  selectAutosavePayload,
} from '../components/attendance/contentAutosaver.js'
import { loadPendingSessionContent, pickContentToShow } from '../services/pendingSessionContent.js'
import { createBulkActions } from '../components/attendance/BulkActions.js'
import { createAutoDraftManager } from '../components/attendance/AutoDraftManager.js'
import { createJustifModalManager } from '../components/attendance/JustifModalManager.js'
import { createStudentList } from '../components/attendance/StudentList.js'
import { createGradePanel } from '../components/attendance/GradePanel.js'
import { createObservationSaveButton } from '../components/attendance/ObservationSaveButton.js'
import { createPresentRatingsPanel } from '../components/attendance/PresentRatingsPanel.js'
import { logSubstituteActivity } from '../services/substituteAuditService.js'
import { renderSessionRepertoirePanel } from '../components/SessionRepertoirePanel.js'
import { getRepertoireAdapter, RepertoireUnavailableError } from '../../modules/repertoire/api/repertoireRuntime.js'
import { resolverPertenenciaClase } from '../services/suplenciaService.js'
import { generateDailyReport, generateMonthlyAttendance } from '../services/reportService.js'
// reportService dynamically imported on demand for performance

/**
 * Repertorio es un módulo piloto: para maestros fuera del piloto, getRepertoireAdapter
 * lanza RepertoireUnavailableError. Eso NO debe romper la toma de asistencia — el panel
 * de repertorio ya sabe mostrarse como "no disponible" cuando el adaptador es null.
 * @returns {object|null} adaptador, o null si el módulo no está disponible para este maestro
 */
function _resolveRepertoireAdapter(maestroId) {
  try {
    return getRepertoireAdapter({ actorContext: { maestroId: maestroId || null } })
  } catch (error) {
    if (error instanceof RepertoireUnavailableError) return null
    throw error
  }
}

/**
 * Vista Asistencia Optimizada (F3+): toma de asistencia con micro-interacciones.
 *
 * Accepts either a DOM element or a string container ID as first argument.
 * When claseId and fecha are provided, loads the class directly via obtenerAsistenciaClase.
 */
/**
 * Renderiza una sesión emergente (sin clase_id) en la vista de asistencia.
 * Carga la sesión por ID, construye un objeto clase sintético desde
 * el campo `actividad`, y extrae los alumnos del campo `asistencia` (jsonb).
 */
async function _renderEmergenteSesion(container, { sesionId, fecha, maestro, router }) {
  try {
    const { data: sesion, error } = await supabase
      .from('sesiones_clase')
      .select('id, actividad, fecha, asistencia, contenido, borrador, estado')
      .eq('id', sesionId)
      .single()

    if (error || !sesion) {
      if (router?.navigate) router.navigate('fechas')
      else window.location.hash = '#/fechas'
      return
    }

    const hoy = new Date()
    const localToday = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
    const fechaHoy = fecha || sesion.fecha || localToday
    const clase = {
      id: sesionId,
      nombre: sesion.actividad || 'Clase Emergente',
      instrumento: '',
    }

    localStorage.setItem('pm_active_clase_id', sesionId)

    // Extraer IDs del jsonb asistencia
    const asistenciaData = Array.isArray(sesion.asistencia) ? sesion.asistencia : []
    const alumnoIds = asistenciaData.map((a) => a.alumno_id).filter(Boolean)

    let alumnos = []
    if (alumnoIds.length > 0) {
      const { data: alumnosData } = await supabase
        .from('alumnos')
        .select('id, nombre_completo, instrumento_principal')
        .in('id', alumnoIds)
      alumnos = alumnosData || []
    }

    const estado = {}
    const justificaciones = {}
    alumnos.forEach((a) => {
      estado[a.id] = null
    })

    // Restaurar estados guardados en la sesión
    asistenciaData.forEach((item) => {
      if (item.estado && alumnos.some((a) => a.id === item.alumno_id)) {
        estado[item.alumno_id] = item.estado
      }
    })

    const cleanup = _renderVista(container, {
      clase,
      horario: null,
      alumnos,
      estado,
      justificaciones,
      maestro,
      fechaHoy,
      claseId: null,
      sesionId,
      hasConflict: false,
      serverDSL: sesion.contenido || '',
      snapshots: [],
      salonNombre: null,
      rutaId: null,
      sesionExistenteData: sesion,
      router,
      repertoireAdapter: _resolveRepertoireAdapter(maestro?.id),
    })

    return typeof cleanup === 'function' ? cleanup : undefined
  } catch (err) {
    console.error('[asistenciaView] Error en sesión emergente:', err.message, err.stack)
    container.innerHTML = `<p class="pm-empty" style="color:var(--pm-danger)">Error: ${escHTML(err.message)}</p>`
  }
}

export async function renderAsistenciaView(
  containerOrId,
  { claseId, fecha, sesionId, router, repertoireAdapter } = {},
) {
  repertoireAdapter ||= _resolveRepertoireAdapter(getMaestroLocal()?.id)
  // Resolve container: accept both DOM element and string ID
  const container =
    typeof containerOrId === 'string' ? document.getElementById(containerOrId) : containerOrId

  if (!container) {
    console.error('[asistenciaView] Container not found:', containerOrId)
    return
  }

  container.innerHTML = `<div class="pm-loading"><div class="pm-spinner"></div></div>`

  const maestro = getMaestroLocal()
  if (!maestro) {
    container.innerHTML = `<p class="pm-empty">No hay sesión activa.</p>`
    return
  }

  if (!claseId) {
    if (sesionId) {
      return _renderEmergenteSesion(container, { sesionId, fecha, maestro, router })
    }
    // Redirigir automáticamente al Calendario/Fechas si no se indica clase
    if (router?.navigate) {
      router.navigate('fechas')
    } else {
      window.location.hash = '#/fechas'
    }
    return
  }

  // Persistir clase activa para otros módulos (ej: Planificación)
  localStorage.setItem('pm_active_clase_id', claseId)

  const hoy = new Date()
  const localToday = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`
  const fechaHoy = fecha || localToday

  try {
    const [afectacion] = await obtenerAfectacionesVigentes([claseId], fechaHoy)
    if (['suspendida', 'sustituida'].includes(afectacion?.tipoAfectacion)) {
      container.innerHTML = `<p class="pm-empty">Clase suspendida y justificada · ${escHTML(afectacion.actividadTitulo)}</p>`
      return
    }
    const exentosInstitucionales = new Set((afectacion?.exentos || []).map((e) => e.alumnoId))
    const diaHoy = hoy.toLocaleDateString('es-ES', { weekday: 'long' }).toLowerCase()

    // ── Batch 1: datos cacheados (instantáneos si hoyView ya cargó) + sesión en paralelo ──
    // La query de sesión NO filtra por maestro_id: una clase con suplente debe
    // resolver a la MISMA sesión del día sin importar quién la abra (titular o
    // suplente) — de lo contrario cada actor crea su propia fila paralela.
    // El filtro por dueño legítimo se aplica después, en JS, una vez que se
    // conoce `clase` (ver maestroIdSesion más abajo).
    // ── Batch 1 Unificado: Traer clases, horarios, inscripciones, sesiones, asistencias y justificaciones en paralelo ──
    const [
      misClases,
      todosHorarios,
      todasInscripciones,
      sesionRes,
      asistenciasRes,
    ] = await Promise.all([
      getMisClases(), // cache: 1min
      getHorariosClases([claseId]), // cache: 5min
      getInscripcionesClases([claseId]), // cache: 2min
      supabase
        .from('sesiones_clase')
        // Solo columnas que existen en sesiones_clase: PostgREST rechaza la
        // consulta ENTERA si se pide una inexistente, y la vista mostraría la
        // clase como vacía. `maestro_id` lo usa el filtro de pertenencia
        // (idsRelevantes) y `emergente_id` la rama de clase suspendida.
        .select('id, maestro_id, asistencia, updated_at, contenido, borrador, estado, emergente_id')
        .eq('clase_id', claseId)
        .eq('fecha', fechaHoy)
        .order('borrador', { ascending: true })   // registradas primero
        .order('updated_at', { ascending: false }), // más reciente primero dentro de cada grupo
      supabase
        .from('asistencias')
        .select('alumno_id, estado, sesion_clase_id, justificacion_texto')
        .eq('clase_id', claseId)
        .eq('fecha', fechaHoy),
    ])
    const clase = misClases.find((c) => c.id === claseId)
    if (!clase) {
      container.innerHTML = `<p class="pm-empty" style="color:var(--pm-danger)">Clase no encontrada.</p>`
      return
    }

    // Dueño de la sesión de HOY: siempre el titular cuando se conoce
    const { maestroIdSesion, esSuplente: esSuplenteDeEstaClase, idsRelevantes } =
      resolverPertenenciaClase(clase, maestro.id)

    // Suplencia: la clase no es del maestro logueado. Antes de abrirla se pide
    // una confirmación corta (una vez por clase y fecha en esta sesión del
    // navegador) para evitar entrar por error a la clase de otro.
    let titularNombreSuplencia = null
    if (esSuplenteDeEstaClase) {
      titularNombreSuplencia = await _nombreTitular(clase)
      const confirmado = await _confirmarEntradaSuplencia(container, {
        clase,
        fecha: fechaHoy,
        titularNombre: titularNombreSuplencia,
      })
      if (!confirmado) {
        if (router?.navigate) router.navigate('hoy')
        else window.location.hash = '#/hoy'
        return
      }
    }

    // Bitácora: registra la simple entrada del suplente a la clase (asíncrono sin bloquear)
    if (esSuplenteDeEstaClase) {
      logSubstituteActivity({
        action: 'SUBSTITUTE_ENTER',
        clase,
        fecha: fechaHoy,
        maestroSuplenteId: maestro.id,
        userId: maestro.user_id || maestro.id || null,
        summary: `El suplente entró a "${clase.nombre || 'Clase'}"`,
      }).catch((err) => console.warn('[asistencia] No se pudo auditar la entrada del suplente:', err))
    }

    const horario = todosHorarios.find((h) => h.dia?.toLowerCase() === diaHoy)

    let alumnos = (todasInscripciones || [])
      .map((i) => (i.alumnos ? { ...i.alumnos, hora_inicio: i.hora_inicio, hora_fin: i.hora_fin, dia: i.dia } : null))
      .filter(Boolean)
      .sort((a, b) => {
        const cmp1 = (a.instrumento_principal || '').localeCompare(b.instrumento_principal || '')
        if (cmp1 !== 0) return cmp1
        return (a.nombre_completo || '').localeCompare(b.nombre_completo || '')
      })

    // Primary session: prefer registered (borrador=false), fallback to most-recent draft
    const todasSesionesHoy = (sesionRes.data || []).filter((s) => idsRelevantes.has(String(s.maestro_id)))
    const sesionExistenteData = todasSesionesHoy[0] || null

    // Merge asistencia from ALL sessions of the day
    const asistenciaMerged = (() => {
      const merged = new Map()
      for (const s of [...todasSesionesHoy].reverse()) {
        if (Array.isArray(s.asistencia)) {
          s.asistencia.forEach((item) => {
            if (item?.alumno_id) merged.set(item.alumno_id, item.estado)
          })
        }
      }
      return [...merged.entries()].map(([alumno_id, estado]) => ({ alumno_id, estado }))
    })()

    const selectedEmergentStudentIds = Array.isArray(sesionExistenteData?.asistencia)
      ? sesionExistenteData.asistencia.map((item) => item?.alumno_id).filter(Boolean)
      : []
    if (sesionExistenteData?.tipo === 'emergente' && selectedEmergentStudentIds.length > 0) {
      const selectedSet = new Set(selectedEmergentStudentIds)
      const loadedIds = new Set(alumnos.map((a) => a.id))
      const missingIds = selectedEmergentStudentIds.filter((id) => !loadedIds.has(id))
      if (missingIds.length > 0) {
        try {
          const { data: alumnosExtra } = await supabase
            .from('alumnos')
            .select('id, nombre_completo, instrumento_principal')
            .in('id', missingIds)
          alumnos = alumnos.concat(alumnosExtra || [])
        } catch (_e) {
          console.warn('[asistencia] No se pudieron cargar alumnos extra de clase emergente:', _e)
        }
      }
      alumnos = alumnos.filter((a) => selectedSet.has(a.id))
    }

    const sesionId = sesionExistenteData?.id || null
    const serverUpdatedAt = sesionExistenteData?.updated_at || null
    const serverDSL = sesionExistenteData?.contenido || ''
    // Texto escrito sin red que aún no llegó al servidor: se recupera de la cola
    // local para que reabrir la clase no lo haga parecer perdido.
    const pendingFound = await loadPendingSessionContent({ sesionId, claseId, fecha: fechaHoy })
    const pendingContent =
      pickContentToShow({
        serverContent: serverDSL,
        serverUpdatedAt: serverUpdatedAt,
        pending: pendingFound,
      }).source === 'queue'
        ? pendingFound.contenido
        : null

    // ── Batch 2: snapshots + salón + ruta + justificaciones (en paralelo ultra-rápido) ──
    const salonIds = clase.salon ? [clase.salon] : []
    const primerInstrumento = clase.instrumento ? clase.instrumento.split(',')[0].trim().toLowerCase() : ''

    const fetchSnapshots = async () => {
      if (!sesionId) return []
      try {
        const { data } = await supabase
          .from('class_session_content_snapshots')
          .select('*')
          .eq('session_id', sesionId)
        return data || []
      } catch (_e) {
        return []
      }
    }

    const fetchRouteVersion = async () => {
      if (!primerInstrumento) return null
      try {
        const query = supabase.from('routes').select('id, route_versions!inner(id)')
        if (typeof query?.ilike === 'function') {
          const { data: routeData } = await query
            .ilike('instrument', `%${primerInstrumento}%`)
            .eq('route_versions.status', 'published')
            .limit(1)
            .maybeSingle()
          return routeData?.route_versions?.[0]?.id || routeData?.route_versions?.id || null
        }
      } catch (_e) {
        console.warn('[asistencia] No se pudo resolver route_version_id:', _e)
      }
      return null
    }

    const fetchJustificaciones = async () => {
      if (!sesionId) return []
      try {
        const { data } = await supabase
          .from('justificaciones')
          .select('*')
          .eq('sesion_id', sesionId)
        return data || []
      } catch (_e) {
        return []
      }
    }

    const [snapshots, salonesData, rutaId, justificacionesRes] = await Promise.all([
      fetchSnapshots(),
      salonIds.length > 0 ? getSalones(salonIds) : Promise.resolve([]), // cache: 1hr
      fetchRouteVersion(),
      fetchJustificaciones(),
    ])

    const salonNombre = salonesData.length > 0 ? salonesData[0].nombre : null

    // Detectar conflicto
    const localKey = `pm_asistencia_${claseId || sesionId}_${fechaHoy}`
    const localUpdatedAt = localStorage.getItem(`${localKey}_updated`)
    let hasConflict = false
    if (serverUpdatedAt && localUpdatedAt) {
      const serverTs = new Date(serverUpdatedAt).getTime()
      const localTs = new Date(localUpdatedAt).getTime()
      if (serverTs > localTs + 5000) hasConflict = true
    }

    // === Estado local ===
    const estado = {}
    let justificaciones = {}
    alumnos.forEach((a) => {
      estado[a.id] = null
    })

    // Restaurar estados de asistencia
    let serverAsistencia = asistenciaMerged
    const _DB_TO_UI = { presente: 'P', ausente: 'A', justificado: 'J', tarde: 'T' }

    if (serverAsistencia.length === 0 && asistenciasRes?.data?.length > 0) {
      serverAsistencia = asistenciasRes.data.map((a) => ({
        alumno_id: a.alumno_id,
        estado: _DB_TO_UI[a.estado] ?? a.estado,
      }))
    }

    serverAsistencia.forEach((item) => {
      if (Object.prototype.hasOwnProperty.call(estado, item.alumno_id)) {
        const estadoNorm = _DB_TO_UI[item.estado] ?? item.estado
        estado[item.alumno_id] = estadoNorm
      }
    })

    // Restaurar estados "J" desde justificaciones
    if (Array.isArray(justificacionesRes)) {
      justificacionesRes.forEach((j) => {
        if (Object.prototype.hasOwnProperty.call(estado, j.alumno_id)) {
          estado[j.alumno_id] = 'J'
        }
      })
    }

    // Justificadas desde Administración: aparecen como J aunque el maestro ya tenga
    // registros del día, y con su motivo (tabla justificaciones o asistencias).
    aplicarJustificadosDeAsistencias(estado, asistenciasRes?.data)
    justificaciones = construirJustificaciones(justificacionesRes, asistenciasRes?.data)

    // Clase suspendida por una actividad especial: la razón de los alumnos J es la actividad
    if (sesionExistenteData?.emergente_id) {
      let actividadEmergente = null
      try {
        const { data } = await supabase
          .from('sesiones_clase')
          .select('actividad, motivo')
          .eq('id', sesionExistenteData.emergente_id)
          .maybeSingle()
        actividadEmergente = data || null
      } catch (_e) {
        console.warn('[asistencia] No se pudo cargar la actividad que suspendió la clase:', _e)
      }
      justificaciones = justificacionesPorActividad(estado, actividadEmergente, justificaciones)
    }

    for (const alumno of alumnos) {
      if (!exentosInstitucionales.has(alumno.id)) continue
      estado[alumno.id] = 'J'
      justificaciones[alumno.id] = { motivo: afectacion.actividadTitulo }
    }

    // === Render ===
    _renderVista(container, {
      clase,
      horario,
      alumnos,
      estado,
      justificaciones,
      maestro,
      maestroIdSesion,
      exentosInstitucionales,
      fechaHoy,
      claseId,
      sesionId,
      hasConflict,
      serverDSL,
      pendingContent,
      snapshots,
      salonNombre,
      rutaId,
      sesionExistenteData,
      router,
      repertoireAdapter,
    })

    if (esSuplenteDeEstaClase) {
      container.insertAdjacentHTML(
        'afterbegin',
        `<div class="pm-suplencia-franja" role="status"><i class="bi bi-arrow-repeat me-1"></i>Estás registrando como <strong>suplente</strong> de ${escHTML(titularNombreSuplencia || 'el titular')}. La clase queda cubierta para los dos.</div>`,
      )
    }
  } catch (err) {
    console.error('[asistenciaView] Error fatal:', err.message, err.stack)
    container.innerHTML = `<p class="pm-empty" style="color:var(--pm-danger)">Error: ${escHTML(err.message)}</p>`
  }
}

// ─── Suplencias: confirmación y nombre del titular ──────────────

async function _nombreTitular(clase) {
  const titularId = clase?.maestro_principal_id || clase?.maestro_id
  if (!titularId) return null
  try {
    const { data } = await supabase.from('maestros').select('nombre_completo').eq('id', titularId).maybeSingle()
    return data?.nombre_completo || null
  } catch (_) {
    return null
  }
}

function _claveConfirmacionSuplencia(claseId, fecha) {
  return `pm_suplencia_ok_${claseId}_${fecha}`
}

/**
 * Pantalla de confirmación dentro del contenedor (sin diálogos del navegador).
 * Resuelve true si el suplente confirma; false si cancela.
 */
function _confirmarEntradaSuplencia(container, { clase, fecha, titularNombre }) {
  const clave = _claveConfirmacionSuplencia(clase.id, fecha)
  try {
    if (sessionStorage.getItem(clave) === '1') return Promise.resolve(true)
  } catch (_) { /* sin storage: se pregunta */ }

  return new Promise((resolve) => {
    container.innerHTML = `
      <div class="pm-suplencia-confirm" role="dialog" aria-modal="true" aria-labelledby="pm-suplencia-confirm-title">
        <div class="pm-suplencia-confirm-icon"><i class="bi bi-arrow-repeat"></i></div>
        <h2 id="pm-suplencia-confirm-title">Esta clase no es tuya</h2>
        <p><strong>${escHTML(clase.nombre || 'Clase')}</strong> es de <strong>${escHTML(titularNombre || 'otro maestro')}</strong>. Tú figuras como suplente.</p>
        <p class="pm-suplencia-confirm-help">¿Vas a cubrirla y registrarla tú hoy?</p>
        <div class="pm-suplencia-confirm-actions">
          <button type="button" class="pm-btn pm-btn-secondary" data-accion="cancelar">Cancelar</button>
          <button type="button" class="pm-btn pm-btn-primary" data-accion="confirmar">Sí, voy a registrarla</button>
        </div>
      </div>`
    container.querySelector('[data-accion="confirmar"]').addEventListener('click', () => {
      try { sessionStorage.setItem(clave, '1') } catch (_) { /* sin storage */ }
      container.innerHTML = `<div class="pm-loading"><div class="pm-spinner"></div></div>`
      resolve(true)
    })
    container.querySelector('[data-accion="cancelar"]').addEventListener('click', () => resolve(false))
  })
}

if (typeof document !== 'undefined' && !document.getElementById('pm-suplencia-asist-styles')) {
  const st = document.createElement('style')
  st.id = 'pm-suplencia-asist-styles'
  st.textContent = `
    .pm-suplencia-franja { position: sticky; top: 0; z-index: 20; background: #e0f2fe; color: #0369a1; border-bottom: 2px solid #0ea5e9; padding: 0.5rem 0.75rem; font-size: 0.85rem; }
    [data-theme="dark"] .pm-suplencia-franja { background: rgba(14,165,233,0.18); color: #7dd3fc; }
    .pm-suplencia-confirm { max-width: 420px; margin: 2rem auto; padding: 1.5rem; border: 2px solid #0ea5e9; border-radius: 16px; text-align: center; background: var(--pm-surface, #fff); }
    .pm-suplencia-confirm-icon { font-size: 2rem; color: #0ea5e9; }
    .pm-suplencia-confirm h2 { font-size: 1.2rem; margin: 0.5rem 0; }
    .pm-suplencia-confirm-help { color: var(--pm-text-muted, #6b7280); }
    .pm-suplencia-confirm-actions { display: flex; gap: 0.75rem; justify-content: center; margin-top: 1rem; flex-wrap: wrap; }
  `
  document.head.appendChild(st)
}

function _renderVista(container, ctx) {
  const {
    clase,
    horario,
    alumnos,
    estado,
    justificaciones,
    maestro,
    maestroIdSesion,
    exentosInstitucionales = new Set(),
    fechaHoy,
    claseId,
    snapshots,
    serverDSL,
    pendingContent = null,
    hasConflict,
    salonNombre,
    rutaId,
    sesionExistenteData,
    router,
    repertoireAdapter,
  } = ctx
  let sesionId = ctx.sesionId
  let lastSignedContent = serverDSL || ''
  let isSessionRegistered =
    Boolean(ctx.sesionId) &&
    (sesionExistenteData?.borrador === false ||
      sesionExistenteData?.estado === 'registrada' ||
      sesionExistenteData?.estado === 'cerrada')

  const navigateTo = (route) => {
    if (router?.navigate) {
      router.navigate(route)
      return
    }
    window.location.hash = `#/${route}`
  }

  // Cleanup registry — all destroyable sub-components register here
  const _cleanups = []
  const localKey = `pm_asistencia_${claseId || sesionId}_${fechaHoy}`
  // Texto pendiente de la cola local (escrito sin red) gana sobre el del servidor.
  let dslContent = pendingContent ?? serverDSL
  let _saveTimer = null
  /** @type {ReturnType<typeof createContentAutosaver> | null} */
  let contentSaver = null
  const _saveMutex = createAsyncMutex()
  let planificationCard = null
  let _summaryPanel = null

  // Local CSS for badges with high contrast
  if (!document.getElementById('pm-asist-badge-styles')) {
    const badgeStyle = document.createElement('style')
    badgeStyle.id = 'pm-asist-badge-styles'
    badgeStyle.textContent = `
      .pm-badge { 
        display: inline-flex; align-items: center; justify-content: center;
        padding: 0.25rem 0.6rem; border-radius: 20px; font-size: 0.7rem; font-weight: 700; 
        background: var(--pm-primary-light, rgba(59,130,246,0.15)); color: var(--pm-primary, #3b82f6);
        white-space: nowrap; border: 1px solid rgba(59,130,246,0.3);
      }
      .pm-badge-warning { background: rgba(245,158,11,0.15); color: #d97706; border-color: rgba(245,158,11,0.3); }
      .pm-badge-danger { background: rgba(239,68,68,0.15); color: #dc2626; border-color: rgba(239,68,68,0.3); }
      .pm-badge-muted { background: var(--pm-surface-2, #374151); color: #e5e7eb; border-color: rgba(255,255,255,0.2); }
      [data-theme="light"] .pm-badge-muted { background: #e5e7eb; color: #374151; border-color: #d1d5db; }
    `
    document.head.appendChild(badgeStyle)
  }

  container.innerHTML = `
    <style>
.pm-saved-overlay {
  --pm-overlay-bg: rgb(15 23 42 / 0.68);
  --pm-surface: var(--bs-body-bg, #ffffff);
  --pm-surface-soft: var(--bs-tertiary-bg, #f8fafc);
  --pm-border: var(--bs-border-color, #dbe3ee);
  --pm-text: var(--bs-body-color, #172033);
  --pm-muted: var(--bs-secondary-color, #64748b);
  --pm-primary: var(--bs-primary, #2563eb);
  --pm-primary-soft: rgb(37 99 235 / 0.1);
  --pm-success: var(--bs-success, #16a34a);
  --pm-success-soft: rgb(22 163 74 / 0.12);
  --pm-whatsapp: #168c4b;
  --pm-whatsapp-soft: rgb(22 140 75 / 0.12);
  --pm-shadow: 0 24px 60px rgb(15 23 42 / 0.22);

  position: fixed;
  inset: 0;
  z-index: 1080;

  display: grid;
  place-items: center;

  padding: clamp(12px, 3vw, 32px);
  overflow-y: auto;

  background: var(--pm-overlay-bg);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.pm-saved-dialog {
  width: min(100%, 760px);
  max-height: calc(100dvh - 24px);
  overflow-y: auto;

  color: var(--pm-text);
  background: var(--pm-surface);
  border: 1px solid var(--pm-border);
  border-radius: 20px;
  box-shadow: var(--pm-shadow);
}

/* Header */

.pm-saved-header {
  display: flex;
  align-items: center;
  gap: 14px;

  padding: 20px;
  border-bottom: 1px solid var(--pm-border);
}

.pm-saved-status-icon {
  flex: 0 0 auto;

  display: grid;
  place-items: center;

  width: 48px;
  height: 48px;

  color: var(--pm-success);
  font-size: 1.5rem;

  background: var(--pm-success-soft);
  border: 1px solid rgb(22 163 74 / 0.2);
  border-radius: 14px;

  animation: pm-saved-pop 380ms ease-out both;
}

.pm-saved-header-copy {
  min-width: 0;
}

.pm-saved-eyebrow {
  display: block;
  margin-bottom: 2px;

  color: var(--pm-success);
  font-size: 0.72rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.pm-saved-header h2 {
  margin: 0;

  color: var(--pm-text);
  font-size: clamp(1.15rem, 3vw, 1.45rem);
  font-weight: 700;
  line-height: 1.2;
}

.pm-saved-header p {
  margin: 4px 0 0;

  color: var(--pm-muted);
  font-size: 0.875rem;
  line-height: 1.45;
}

/* Contenido */

.pm-saved-content {
  display: grid;
  gap: 20px;
  padding: 20px;
}

.pm-action-section {
  min-width: 0;
}

.pm-section-heading {
  display: flex;
  align-items: center;
  gap: 8px;

  margin-bottom: 10px;

  color: var(--pm-muted);
}

.pm-section-heading i {
  color: var(--pm-primary);
  font-size: 0.95rem;
}

.pm-section-heading h3 {
  margin: 0;

  color: inherit;
  font-size: 0.77rem;
  font-weight: 700;
  letter-spacing: 0.045em;
  text-transform: uppercase;
}

/* Cuadrícula */

.pm-actions-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.pm-actions-grid-featured,
.pm-actions-grid-share {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

/* Tarjetas de acción */

.pm-action-card {
  position: relative;

  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;

  width: 100%;
  min-width: 0;
  min-height: 72px;

  padding: 11px 12px;

  color: var(--pm-text);
  text-align: left;

  background: var(--pm-surface-soft);
  border: 1px solid var(--pm-border);
  border-radius: 14px;

  cursor: pointer;
  transition:
    transform 160ms ease,
    border-color 160ms ease,
    background-color 160ms ease,
    box-shadow 160ms ease;
}

.pm-action-card:hover {
  border-color: color-mix(in srgb, var(--pm-primary) 55%, var(--pm-border));
  background: color-mix(
    in srgb,
    var(--pm-primary-soft) 45%,
    var(--pm-surface)
  );
  box-shadow: 0 8px 20px rgb(15 23 42 / 0.08);
  transform: translateY(-1px);
}

.pm-action-card:active {
  transform: translateY(0);
}

.pm-action-card:focus-visible,
.pm-nav-button:focus-visible {
  outline: 3px solid color-mix(in srgb, var(--pm-primary) 35%, transparent);
  outline-offset: 2px;
}

.pm-action-card-primary {
  background: var(--pm-primary-soft);
  border-color: color-mix(
    in srgb,
    var(--pm-primary) 28%,
    var(--pm-border)
  );
}

.pm-action-card-whatsapp {
  background: var(--pm-whatsapp-soft);
  border-color: color-mix(
    in srgb,
    var(--pm-whatsapp) 28%,
    var(--pm-border)
  );
}

.pm-action-card-whatsapp .pm-action-icon {
  color: var(--pm-whatsapp);
  background: var(--pm-whatsapp-soft);
}

/* Iconos */

.pm-action-icon {
  display: grid;
  place-items: center;

  width: 38px;
  height: 38px;

  color: var(--pm-primary);
  font-size: 1rem;

  background: var(--pm-primary-soft);
  border-radius: 11px;
}

.pm-action-content {
  min-width: 0;
}

.pm-action-content strong,
.pm-action-content small {
  display: block;
}

.pm-action-content strong {
  color: var(--pm-text);
  font-size: 0.9rem;
  font-weight: 650;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.pm-action-content small {
  margin-top: 3px;

  color: var(--pm-muted);
  font-size: 0.75rem;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.pm-action-arrow {
  color: var(--pm-muted);
  font-size: 0.8rem;
}

.pm-action-badge {
  align-self: start;

  padding: 3px 6px;

  color: var(--pm-primary);
  font-size: 0.62rem;
  font-weight: 800;
  letter-spacing: 0.04em;

  background: var(--pm-primary-soft);
  border-radius: 6px;
}

/* Navegación inferior */

.pm-saved-footer {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;

  padding: 14px 20px 20px;
  border-top: 1px solid var(--pm-border);
}

.pm-nav-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;

  min-height: 42px;
  padding: 9px 14px;

  color: var(--pm-text);
  font-size: 0.85rem;
  font-weight: 650;

  background: transparent;
  border: 1px solid var(--pm-border);
  border-radius: 12px;

  cursor: pointer;
  transition:
    background-color 160ms ease,
    border-color 160ms ease,
    transform 160ms ease;
}

.pm-nav-button:hover {
  background: var(--pm-surface-soft);
  border-color: color-mix(
    in srgb,
    var(--pm-primary) 40%,
    var(--pm-border)
  );
}

.pm-nav-button-primary {
  color: #ffffff;
  background: var(--pm-primary);
  border-color: var(--pm-primary);
}

.pm-nav-button-primary:hover {
  color: #ffffff;
  background: color-mix(in srgb, var(--pm-primary) 88%, #000000);
  border-color: transparent;
}

/* Modo oscuro de Bootstrap */

[data-bs-theme='dark'] .pm-saved-overlay {
  --pm-overlay-bg: rgb(2 6 23 / 0.78);
  --pm-surface: var(--bs-body-bg, #111827);
  --pm-surface-soft: var(--bs-tertiary-bg, #192233);
  --pm-border: var(--bs-border-color, #334155);
  --pm-text: var(--bs-body-color, #f1f5f9);
  --pm-muted: var(--bs-secondary-color, #a8b3c4);
  --pm-primary-soft: rgb(96 165 250 / 0.13);
  --pm-success-soft: rgb(74 222 128 / 0.12);
  --pm-whatsapp-soft: rgb(37 211 102 / 0.12);
  --pm-shadow: 0 28px 70px rgb(0 0 0 / 0.48);
}

/* Fallback si la aplicación no usa data-bs-theme */

@media (prefers-color-scheme: dark) {
  .pm-saved-overlay:not(
      :is(
        [data-bs-theme='light'] *,
        [data-bs-theme='light']
      )
    ) {
    --pm-overlay-bg: rgb(2 6 23 / 0.78);
    --pm-surface: #111827;
    --pm-surface-soft: #192233;
    --pm-border: #334155;
    --pm-text: #f1f5f9;
    --pm-muted: #a8b3c4;
    --pm-primary-soft: rgb(96 165 250 / 0.13);
    --pm-success-soft: rgb(74 222 128 / 0.12);
  }
}

/* Tablet pequeña */

@media (max-width: 620px) {
  .pm-saved-overlay {
    place-items: end center;
    padding: 8px;
  }

  .pm-saved-dialog {
    max-height: calc(100dvh - 8px);
    border-radius: 18px 18px 12px 12px;
  }

  .pm-saved-header {
    padding: 16px;
  }

  .pm-saved-content {
    gap: 16px;
    padding: 16px 16px calc(16px + var(--pm-bottom-nav-h, 64px) + env(safe-area-inset-bottom, 0px));
  }

  .pm-saved-footer {
    position: sticky;
    bottom: calc(var(--pm-bottom-nav-h, 64px) + env(safe-area-inset-bottom, 0px) + 8px);
    z-index: 2;

    padding: 12px 16px 16px;
    margin-bottom: 0;

    background: color-mix(
      in srgb,
      var(--pm-surface) 94%,
      transparent
    );
    backdrop-filter: blur(12px);
  }

  .pm-actions-grid {
    grid-template-columns: 1fr;
  }

  .pm-actions-grid-featured,
  .pm-actions-grid-share {
    grid-template-columns: 1fr;
  }

  .pm-action-card {
    min-height: 68px;
  }
}

/* Dispositivos muy estrechos */

@media (max-width: 380px) {
  .pm-saved-header {
    align-items: flex-start;
  }

  .pm-saved-status-icon {
    width: 42px;
    height: 42px;
    border-radius: 12px;
  }

  .pm-saved-footer {
    grid-template-columns: 1fr;
  }

  .pm-action-card {
    grid-template-columns: 36px minmax(0, 1fr) auto;
    padding: 10px;
  }

  .pm-action-icon {
    width: 36px;
    height: 36px;
  }
}

/* Accesibilidad */

@media (prefers-reduced-motion: reduce) {
  .pm-saved-status-icon,
  .pm-action-card,
  .pm-nav-button {
    animation: none;
    transition: none;
  }
}

@keyframes pm-saved-pop {
  from {
    opacity: 0;
    transform: scale(0.72);
  }

  70% {
    transform: scale(1.08);
  }

  to {
    opacity: 1;
    transform: scale(1);
  }
}
      .pm-asist-header { 
        display: flex; align-items: center; gap: 1rem;
        background: linear-gradient(135deg, var(--pm-primary), #1d4ed8); 
        color: white; 
        padding: 1.25rem 1.25rem 2.25rem 1.25rem; 
        border-bottom-left-radius: 28px; 
        border-bottom-right-radius: 28px;
        margin-bottom: 1.5rem;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.1);
        position: relative;
        z-index: 10;
        width: 100%;
      }
      .pm-asist-title { margin: 0; font-size: 1.2rem; font-weight: 800; letter-spacing: -0.02em; color: #fff; }
      .pm-asist-subtitle { margin: 4px 0 0; font-size: 0.75rem; opacity: 0.85; font-weight: 500; color: rgba(255, 255, 255, 0.9); }
      .pm-asist-bulk-circles { display: flex; gap: 0.75rem; align-items: center; }
      .pm-bulk-circle {
        width: 34px; height: 34px; border-radius: 50%; border: 2px solid currentColor;
        display: flex; align-items: center; justify-content: center;
        font-weight: 800; font-size: 0.9rem; cursor: pointer; transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
        background: rgba(255, 255, 255, 0.1);
      }
      .pm-bulk-circle.p { color: #4ade80; border-color: rgba(74, 222, 128, 0.4); }
      .pm-bulk-circle.a { color: #f87171; border-color: rgba(248, 113, 113, 0.4); }
      .pm-bulk-circle:hover { transform: scale(1.1); background: currentColor; color: var(--pm-surface-2); }
      .pm-asist-nombre { cursor: pointer; text-decoration: underline dotted; text-underline-offset: 3px; }
      .pm-asist-nombre:hover { color: var(--pm-primary); }
      .pm-copy-plan-btn {
        display: inline-flex; align-items: center; gap: 0.35rem;
        padding: 0.35rem 0.75rem; border-radius: 20px;
        border: 1px solid var(--pm-border, rgba(255,255,255,0.15));
        background: var(--pm-surface-2, #374151); color: var(--pm-text-muted, #9ca3af);
        font-size: 0.7rem; font-weight: 600; cursor: pointer; transition: all 0.2s;
      }
      .pm-copy-plan-btn:hover { background: var(--pm-primary); color: #fff; border-color: var(--pm-primary); }
      [data-theme="light"] .pm-copy-plan-btn { background: #f3f4f6; color: #6b7280; border-color: #d1d5db; }
      [data-theme="light"] .pm-copy-plan-btn:hover { background: var(--pm-primary); color: #fff; border-color: var(--pm-primary); }
      .pm-cat-btn {
        padding: 0.28rem 0.7rem; border-radius: 16px; border: none;
        background: var(--pm-primary); color: #fff;
        font-size: 0.74rem; font-weight: 600; cursor: pointer;
      }
      .pm-cat-btn:hover { filter: brightness(1.1); }
      .pm-cat-link {
        padding: 0.28rem 0.55rem; border-radius: 16px;
        border: 1px solid var(--pm-border, rgba(255,255,255,0.15));
        background: transparent; color: var(--pm-text-muted, #9ca3af);
        font-size: 0.74rem; cursor: pointer; transition: all 0.15s;
      }
      .pm-cat-link:hover { color: var(--pm-text, #fff); border-color: var(--pm-primary); }
      .pm-cat-opt {
        padding: 0.3rem 0.6rem; border-radius: 8px;
        border: 1px solid var(--pm-border, rgba(255,255,255,0.15));
        background: var(--pm-surface-2, rgba(255,255,255,0.04));
        color: var(--pm-text, inherit); font-size: 0.74rem; cursor: pointer;
      }
      .pm-cat-opt:hover { background: var(--pm-primary); color: #fff; border-color: var(--pm-primary); }
      .pm-cat-hint { font-size: 0.7rem; color: var(--pm-text-muted, #9ca3af); }
      .pm-categoria-bar code {
        background: var(--pm-surface-2, rgba(255,255,255,0.06));
        padding: 0 .25rem; border-radius: 3px; font-size: .9em;
      }
      .pm-cat-btn:focus-visible, .pm-cat-link:focus-visible, .pm-cat-opt:focus-visible {
        outline: 2px solid var(--pm-primary); outline-offset: 2px;
      }
      .pm-route-selector-wrap {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.6rem 1rem;
        background: var(--pm-surface-2, #374151);
        border: 1px solid var(--pm-border, rgba(255,255,255,0.15));
        border-radius: 12px;
        margin: 0 1rem 1rem;
      }
      /* Contenedor de la lista para dar aire lateral */
      .pm-asist-alumnos-container {
        padding: 0 1rem 2rem;
      }
      .pm-route-selector-label {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        font-size: 0.75rem;
        font-weight: 700;
        color: var(--pm-text-muted, #9ca3af);
        white-space: nowrap;
      }
      .pm-route-selector {
        flex: 1;
        padding: 0.35rem 0.75rem;
        border-radius: 20px;
        border: 1px solid var(--pm-border, rgba(255,255,255,0.2));
        background: var(--pm-surface, #2d3748);
        color: var(--pm-text, #e5e7eb);
        font-size: 0.8rem;
        font-weight: 600;
        cursor: pointer;
        appearance: none;
        -webkit-appearance: none;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 16 16'%3E%3Cpath fill='%239ca3af' d='M4 6l4 4 4-4'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: right 0.75rem center;
        padding-right: 2rem;
      }
      .pm-route-selector:focus {
        outline: none;
        border-color: var(--pm-primary, #007aff);
        box-shadow: 0 0 0 2px rgba(0, 122, 255, 0.2);
      }
      [data-theme="light"] .pm-route-selector-wrap { background: #f9fafb; border-color: #e5e7eb; }
      [data-theme="light"] .pm-route-selector { background: #fff; color: #374151; border-color: #d1d5db; }
      [data-theme="light"] .pm-route-selector-label { color: #6b7280; }

      /* ── Planificacion Card Premium (Glassmorphism) ── */
      .pm-planificacion-card {
        background: rgba(var(--pm-surface-rgb, 30, 41, 59), 0.7);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 20px;
        margin: 1rem;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
        overflow: hidden;
      }
      .pm-planificacion-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 1.25rem 1.5rem;
        cursor: pointer;
        transition: all 0.3s ease;
      }
      .pm-planificacion-header:hover { background: rgba(255, 255, 255, 0.05); }
      .pm-planificacion-header-left { display: flex; align-items: center; gap: 1rem; }
      .pm-planificacion-icon-box {
        width: 42px; height: 42px; background: linear-gradient(135deg, var(--pm-primary), #60a5fa);
        border-radius: 12px; display: flex; align-items: center; justify-content: center;
        font-size: 1.4rem; box-shadow: 0 4px 12px rgba(59, 130, 246, 0.3);
      }
      .pm-planificacion-info { display: flex; flex-direction: column; }
      .pm-planificacion-label { font-size: 0.65rem; font-weight: 800; color: var(--pm-primary); text-transform: uppercase; letter-spacing: 1px; }
      .pm-planificacion-nombre { font-size: 1.1rem; font-weight: 700; color: #fff; margin-top: 2px; }
      
      .pm-planificacion-actions { display: flex; align-items: center; gap: 0.75rem; }
      .pm-btn-circle {
        width: 36px; height: 36px; border-radius: 50%; background: rgba(255, 255, 255, 0.1);
        border: 1px solid rgba(255, 255, 255, 0.1); color: #fff; display: flex;
        align-items: center; justify-content: center; cursor: pointer; transition: all 0.2s;
      }
      .pm-btn-circle:hover { background: var(--pm-primary); border-color: var(--pm-primary); transform: rotate(45deg); }
      
      .pm-planificacion-dropdown {
        padding: 0 1.5rem 1.5rem;
        border-top: 1px solid rgba(255, 255, 255, 0.05);
      }
      .pm-planificacion-tabs-pill {
        display: flex; background: rgba(0, 0, 0, 0.2); padding: 4px;
        border-radius: 30px; margin: 1.5rem 0; border: 1px solid rgba(255, 255, 255, 0.05);
      }
      .pm-plan-tab-pill {
        flex: 1; padding: 0.6rem; border: none; background: none; color: var(--pm-text-muted);
        font-size: 0.8rem; font-weight: 700; cursor: pointer; border-radius: 25px; transition: all 0.3s;
      }
      .pm-plan-tab-pill.active { background: var(--pm-primary); color: #fff; box-shadow: 0 4px 12px rgba(59, 130, 246, 0.3); }
      
      .pm-plan-list { max-height: 250px; overflow-y: auto; padding-right: 5px; }
      .pm-plan-item {
        display: flex; align-items: center; gap: 0.75rem; padding: 0.85rem 1rem;
        border-radius: 12px; margin-bottom: 0.5rem; background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.05); cursor: pointer; transition: all 0.2s;
      }
      .pm-plan-item:hover { background: rgba(255, 255, 255, 0.08); transform: translateX(5px); }
      .pm-plan-item.active { border-color: var(--pm-primary); background: rgba(59, 130, 246, 0.1); }
      .pm-plan-item-icon { font-size: 1.1rem; }
      .pm-plan-item-name { flex: 1; font-weight: 600; font-size: 0.9rem; }
      [data-theme="light"] .pm-planificacion-card { background: #fff; border-color: #e5e7eb; box-shadow: 0 2px 8px rgba(0,0,0,0.06); }
      [data-theme="light"] .pm-planificacion-header:hover { background: #f9fafb; }
      [data-theme="light"] .pm-planificacion-dropdown { background: #f9fafb; }
      [data-theme="light"] .pm-plan-item:hover { background: rgba(0,122,255,0.05); }

      .pm-active-tema-badge {
        font-size: 0.75rem;
        background: rgba(59, 130, 246, 0.15);
        color: var(--pm-primary);
        padding: 3px 10px;
        border-radius: 12px;
        margin-top: 5px;
        display: inline-block;
        font-weight: 600;
        border: 1px solid rgba(59, 130, 246, 0.3);
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      /* ── Banner de Indicador Activo de Hoy (1-Tap Evaluation) ── */
      .pm-asist-ind-card {
        background: linear-gradient(135deg, rgba(79, 70, 229, 0.08) 0%, rgba(56, 189, 248, 0.06) 100%);
        border: 1px solid rgba(99, 102, 241, 0.28);
        border-radius: 16px;
        padding: 0.85rem 1.1rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.04);
        transition: all 0.2s ease;
      }
      .pm-asist-ind-card--empty {
        background: rgba(245, 158, 11, 0.06);
        border-color: rgba(245, 158, 11, 0.25);
      }
      .pm-asist-ind-info {
        flex: 1;
        min-width: 220px;
      }
      .pm-asist-ind-badge {
        font-size: 0.65rem;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: #818cf8;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-bottom: 0.2rem;
      }
      .pm-asist-ind-title {
        font-size: 0.95rem;
        font-weight: 800;
        color: var(--pm-text, #0f172a);
        line-height: 1.3;
      }
      .pm-asist-ind-breadcrumb {
        font-size: 0.72rem;
        font-weight: 600;
        color: var(--pm-text-muted, #64748b);
        margin-top: 0.15rem;
      }
      .pm-asist-ind-actions {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
      }
      .pm-asist-ind-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 0.5rem 0.95rem;
        border-radius: 10px;
        font-size: 0.82rem;
        font-weight: 800;
        cursor: pointer;
        text-decoration: none;
        transition: all 0.18s ease;
        border: none;
      }
      .pm-asist-ind-btn--primary {
        background: linear-gradient(135deg, #4f46e5 0%, #3b82f6 100%);
        color: #fff;
        box-shadow: 0 2px 10px rgba(79, 70, 229, 0.35);
      }
      .pm-asist-ind-btn--primary:hover {
        transform: translateY(-1px);
        box-shadow: 0 4px 14px rgba(79, 70, 229, 0.45);
        color: #fff;
      }
      .pm-asist-ind-btn--outline {
        background: var(--pm-surface, #fff);
        border: 1px solid var(--pm-border, #cbd5e1);
        color: var(--pm-text, #334155);
      }
      .pm-asist-ind-btn--outline:hover {
        background: var(--pm-surface-2, #f1f5f9);
        color: #0f172a;
      }
      .pm-asist-ind-btn--secondary {
        background: rgba(245, 158, 11, 0.15);
        color: #b45309;
        border: 1px solid rgba(245, 158, 11, 0.3);
      }
      [data-theme="dark"] .pm-asist-ind-card {
        background: linear-gradient(135deg, rgba(79, 70, 229, 0.14) 0%, rgba(56, 189, 248, 0.09) 100%);
        border-color: rgba(99, 102, 241, 0.35);
      }
      [data-theme="dark"] .pm-asist-ind-btn--outline {
        background: #1e293b;
        border-color: rgba(255, 255, 255, 0.15);
        color: #f1f5f9;
      }

      .pm-planificacion-toggle-btn {
        transition: transform 0.25s ease;
      }
      .pm-planificacion-card.open .pm-planificacion-toggle-btn {
        transform: rotate(180deg);
      }

      .pm-route-tree-dropdown-box {
        margin-top: 1rem;
        padding-top: 1rem;
        border-top: 1px dashed rgba(255, 255, 255, 0.1);
        max-height: none;
        overflow: visible;
        padding-right: 0;
      }
      /* Scrollbar minimalista para el árbol */
      .pm-route-tree-dropdown-box::-webkit-scrollbar { width: 4px; }
      .pm-route-tree-dropdown-box::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }
      [data-theme="light"] .pm-active-tema-badge {
        background: rgba(0, 122, 255, 0.08);
        border-color: rgba(0, 122, 255, 0.2);
      }
      [data-theme="light"] .pm-route-tree-dropdown-box {
        border-top-color: #e5e7eb;
      }
      /* Reserva un espacio fuera del área de scroll para el FAB.
         Así no se superpone a los controles de asistencia. */
      .pm-view:has(.pm-view-content.active .pm-asist-root) {
        margin-bottom: calc(var(--pm-bottom-nav-h, 64px) + 88px + env(safe-area-inset-bottom, 0px));
        padding-bottom: 0 !important;
      }
      .pm-view-content.active:has(.pm-asist-root) {
        transform: none !important;
      }
      .pm-asist-actions-fixed {
        position: static;
        margin-top: 1rem;
        padding: 0;
        background: transparent;
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        justify-content: flex-end;
        align-items: center;
        max-width: calc(100vw - 28px);
        gap: 0.65rem;
        z-index: 1050;
        border: none;
        box-shadow: none;
        pointer-events: none; /* Solo los botones reciben eventos */
      }
      .pm-asist-btn-obs {
        pointer-events: auto;
        background: var(--pm-surface, #1e293b);
        color: var(--pm-text, #fff);
        border: 1px solid var(--pm-border, rgba(255, 255, 255, 0.15));
        padding: 0.6rem 1.1rem;
        border-radius: 999px;
        font-weight: 600;
        font-size: 0.82rem;
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        cursor: pointer;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
        transition: all 0.2s ease;
        white-space: nowrap;
      }
      .pm-asist-btn-obs:hover {
        background: var(--pm-surface-2, #334155);
        transform: translateY(-2px);
      }
      .pm-asist-btn-save {
        position: fixed;
        bottom: calc(var(--pm-bottom-nav-h, 64px) + 20px + env(safe-area-inset-bottom, 0px));
        right: max(18px, env(safe-area-inset-right, 0px));
        z-index: 1050;
        pointer-events: auto;
        background: linear-gradient(135deg, var(--pm-primary, #2563eb) 0%, #1d4ed8 100%);
        color: #fff;
        border: 1px solid rgba(255, 255, 255, 0.2);
        box-sizing: border-box;
        width: 56px;
        height: 56px;
        min-width: 56px;
        min-height: 56px;
        padding: 0;
        border-radius: 50%;
        font-size: 1.4rem;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(37, 99, 235, 0.45), 0 2px 8px rgba(0, 0, 0, 0.2);
        transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
        white-space: nowrap;
      }
      .pm-asist-btn-save:hover {
        transform: translateY(-2px) scale(1.02);
        box-shadow: 0 12px 30px rgba(37, 99, 235, 0.55), 0 4px 10px rgba(0, 0, 0, 0.25);
      }
      .pm-asist-btn-obs:active, .pm-asist-btn-save:active { transform: scale(0.96); }

      /* ═════════════════════════════════════════════════════════════
         MOBILE OPTIMIZATION — max-width: 767px
         ═════════════════════════════════════════════════════════════ */
      @media (max-width: 767px) {
        /* ── Reduce overall padding/margins for compact layout ── */
        .pm-asist-header {
          padding: 1rem 1rem 1.5rem 1rem;
          margin-bottom: 1rem;
        }

        .pm-asist-alumnos-container {
          padding: 0 0.75rem 1.5rem 0.75rem;
        }

        .pm-route-selector-wrap {
          margin: 0 0.75rem 0.75rem 0.75rem;
          padding: 0.5rem 0.75rem;
        }

        /* ── DSL Editor: larger for more writing space ── */
        .pm-dsl-editor-container {
          min-height: 220px;
        }

        .pm-dsl-editable {
          min-height: 220px;
          padding: 0.85rem;
          font-size: 0.9rem;
        }

        .pm-dsl-placeholder {
          font-size: 0.75rem;
          line-height: 1.3;
          opacity: 0.7;
        }

        .pm-dsl-placeholder-title {
          font-size: 0.8rem;
          margin-bottom: 0.3rem;
        }

        .pm-dsl-placeholder-example {
          margin-bottom: 0.3rem;
          gap: 0.25rem;
        }

        .pm-dsl-placeholder-guide {
          font-size: 0.7rem;
        }

        /* ── Toolbar: compact buttons ── */
        .dsl-toolbar {
          flex-wrap: wrap;
          gap: 0.4rem;
          padding: 0.5rem;
        }

        .pm-dsl-tool-btn {
          padding: 0.45rem 0.5rem;
          font-size: 0.75rem;
          flex: 0 1 auto;
          min-width: fit-content;
        }

        .pm-dsl-tool-btn.ai {
          font-size: 0.7rem;
          padding: 0.4rem 0.6rem;
        }

        /* ── Actions bar: floating FAB for mobile ── */
        .pm-asist-actions-fixed {
          bottom: calc(var(--pm-bottom-nav-h, 64px) + 12px);
          right: 14px;
          left: auto;
          padding: 0;
          background: transparent;
          border: none;
          box-shadow: none;
          gap: 0.5rem;
        }

        .pm-asist-btn-obs {
          padding: 0.5rem 0.95rem;
          font-size: 0.78rem;
          border-radius: 999px;
          min-height: unset;
        }

        .pm-asist-btn-save {
          right: max(14px, env(safe-area-inset-right, 0px));
        }

        .pm-asist-btn-obs i {
          font-size: 0.95rem;
        }

        /* ── Planificación card: collapse some info ── */
        .pm-planificacion-card {
          margin: 0.75rem;
        }

        .pm-planificacion-header {
          padding: 1rem 1.25rem;
        }

        .pm-planificacion-info {
          min-width: 0;
        }

        .pm-planificacion-nombre {
          font-size: 1rem;
        }

        /* ── Mapa de contenido de la malla: altura completa para visualización clara ── */
        .pm-route-tree-dropdown-box {
          max-height: none;
          overflow: visible;
        }

        /* ── Reduce section margins ── */
        .pm-asist-dsl-section {
          margin-top: 1.25rem !important;
          padding: 0 0.75rem;
        }

        .pm-asist-section-title {
          font-size: 1rem;
          margin-bottom: 0.75rem;
        }

        /* ── Optimize list items spacing ── */
        .pm-asist-item {
          margin-bottom: 0.45rem;
          padding: 0.65rem;
        }

        .pm-asist-nombre {
          font-size: 0.95rem;
        }

        .pm-asist-instrumento {
          font-size: 0.75rem;
        }
      }
    </style>

    <!-- Tour inyectado por AsistenciaTour.js -->

    <div class="pm-asist-root pm-animate-fade-in" style="position:relative; min-height:100vh; padding: 0;">
      <div id="pm-attendance-header"></div>

      <div class="pm-asist-content" style="padding: 0 1rem 160px;">
        <div class="pm-asist-progress-wrap" id="pm-progress-wrap" style="display:none; margin: 1rem 0;">
          <div class="pm-asist-progress-bar">
            <div class="pm-asist-progress-fill" id="pm-progress-fill"></div>
          </div>
          <span class="pm-asist-progress-label" id="pm-progress-label">0/${alumnos.length}</span>
        </div>

        <div id="pm-asist-announce" role="status" aria-live="polite" aria-atomic="true" class="pm-visually-hidden"></div>

        <!-- 1. Lista de Alumnos (Asistencia) -->
        <div id="pm-alumnos-list" class="pm-alumnos-queue"></div>

        <div id="pm-signed-observations" class="mt-3"></div>

        <!-- 2. Bloque de Observaciones (Registro de Clase) -->
        <div class="pm-asist-dsl-section" style="margin-top:1.5rem;">
          <h3 class="pm-asist-section-title"><i class="bi bi-chat-left-text"></i> Observaciones de Clase</h3>
          <div id="pm-dsl-toolbar-container" style="margin-bottom:0.5rem;"></div>
          <div id="pm-dsl-editor-container"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-top:0.5rem;">
            <div id="pm-draft-indicator" style="display:none; padding:0.25rem 0.5rem; font-size:0.75rem; color:var(--pm-text-muted);"></div>
            <div id="pm-content-save-status" role="status" aria-live="polite" style="padding:0.25rem 0.5rem; font-size:0.75rem; color:var(--pm-text-muted);"></div>
            <button class="pm-copy-plan-btn" id="btn-copy-as-plan" title="Copiar este contenido como borrador de planificación">
              <i class="bi bi-clipboard-plus"></i> Copiar como planificación
            </button>
          </div>
        </div>

        <!-- 3. Planificación Académica (Mapa de Contenido y Posición Actual) -->
        <div id="pm-planificacion-card" class="pm-planificacion-card" style="margin: 1.5rem 0;">
          <div id="pm-planificacion-header" class="pm-planificacion-header">
            <div class="pm-planificacion-header-left">
              <div class="pm-planificacion-icon-box">🗺️</div>
              <div class="pm-planificacion-info">
                <div class="pm-planificacion-label">Planificación Académica</div>
                <div id="pm-planificacion-nombre" class="pm-planificacion-nombre">Cargando...</div>
                <div id="pm-active-tema-badge" class="pm-active-tema-badge" style="display:none;"></div>
              </div>
            </div>
            <div class="pm-planificacion-actions">
              <button id="btn-manage-planning" class="pm-btn-circle" title="Ajustar Estructura">
                <i class="bi bi-gear-fill"></i>
              </button>
              <i class="bi bi-chevron-down pm-planificacion-toggle-btn"></i>
            </div>
          </div>
          <div id="pm-planificacion-dropdown" class="pm-planificacion-dropdown" style="display:none;">
            <div class="pm-planificacion-tabs-pill">
              <button class="pm-plan-tab-pill active" data-tab="rutas">Mis Rutas</button>
              <button class="pm-plan-tab-pill" data-tab="planificaciones">Biblioteca</button>
            </div>
            <div id="pm-plan-list-rutas" class="pm-plan-list"></div>
            <div id="pm-plan-list-planificaciones" class="pm-plan-list" style="display:none;"></div>
            
            <!-- EL ARBOL / MAPA VIVE AQUI DENTRO -->
            <div id="pm-route-tree-container" class="pm-route-tree-dropdown-box"></div>
            <div id="pm-curriculo-proposal-trigger" style="padding:0.5rem 0.75rem 0.75rem;">
              <button class="pm-btn pm-btn-outline" id="btn-proponer-curriculo" style="width:100%;font-size:0.82rem;">
                <i class="bi bi-stars"></i> Proponer plan curricular con IA
              </button>
            </div>
          </div>
        </div>

      <div id="pm-academic-tools" style="margin-top:1.5rem; display:none;"></div>
      <div id="pm-session-repertoire" style="margin-top:1.5rem;"></div>

      <!-- Barra de Acciones Fija (Por encima del menú inferior) -->
      <div class="pm-asist-actions-fixed">
        <button id="btn-guardar-obs" class="pm-asist-btn-obs" style="display:none;">
          <i class="bi bi-chat-left-text"></i> Observación
        </button>
        <button id="btn-evaluar-presentes" type="button" class="pm-asist-btn-obs">
          <i class="bi bi-star"></i> Evaluar presentes
        </button>
        <button id="btn-guardar" type="button" class="pm-asist-btn-save" aria-label="Guardar sesión" title="Guardar sesión">
          <i class="bi bi-floppy" aria-hidden="true"></i>
        </button>
      </div>
    </div> <!-- Fin pm-asist-content -->
    </div>

    <!-- Modales... -->
  `

  // ── Attendance Counts Helper ──
  const _getAttendanceCounts = () => {
    let p = 0, j = 0, a = 0
    for (const al of alumnos) {
      const val = estado[al.id]
      if (val === 'P') p++
      else if (val === 'J') j++
      else if (val === 'A') a++
    }
    return { P: p, J: j, A: a }
  }

  // ── Attendance Header ──
  const headerContainer = container.querySelector('#pm-attendance-header')
  const headerComp = createAttendanceHeader(headerContainer, {
    clase,
    horario,
    salonNombre,
    fechaHoy,
    totalAlumnos: alumnos.length,
    counts: _getAttendanceCounts(),
    hasConflict,
    onBack: () => {
      tour.destroy()
      try {
        _justifModal.close()
      } catch (_) { }
      _cleanups.forEach((fn) => {
        try { fn() } catch (_) { }
      })
      navigateTo('hoy')
    },
  })
  _cleanups.push(() => headerComp.destroy())

  // ── Mapa de rutas del maestro (mismo panel que en "Hoy") ──
  const mapaBtnAnchor = headerContainer?.querySelector('#pm-sync-badge-container')?.parentElement
  if (mapaBtnAnchor) {
    const mapaBtn = document.createElement('button')
    mapaBtn.className = 'pm-mapa-btn pm-asist-mapa-btn'
    mapaBtn.title = 'Mapa de rutas'
    mapaBtn.setAttribute('aria-label', 'Mapa de rutas de la clase')
    mapaBtn.innerHTML = '<i class="bi bi-signpost-2-fill"></i>'
    mapaBtn.addEventListener('click', () => abrirMapaDeRutas(claseId, maestro, fechaHoy))
    mapaBtnAnchor.insertBefore(mapaBtn, mapaBtnAnchor.firstChild)
  }

  // ── Sync queue badge ──
  const badgeContainer = container.querySelector('#pm-sync-badge-container')
  if (badgeContainer) {
    const badge = createSyncQueueBadge()
    badgeContainer.appendChild(badge.el)
  }

  // === Editor DSL & Toolbar Section ===
  let categoriaTrabajo = { codigo: null, origen: null }

  // Estado visible para el maestro: guardado / pendiente de sincronizar / falló.
  // Debe declararse ANTES de montar el editor: con texto ya guardado, el editor
  // emite `onChange` al montarse, el autosaver emite su estado y llega aquí. Si
  // `statusEl` se declarara después, esa primera emisión caería en su zona muerta
  // temporal y la vista entera moriría con «Cannot access … before initialization».
  const statusEl = container.querySelector('#pm-content-save-status')
  function _renderContentStatus(status) {
    if (!statusEl) return
    statusEl.textContent = contentStatusLabel(status)
    statusEl.dataset.status = status
    statusEl.style.color =
      status === 'failed' ? 'var(--pm-danger)' : status === 'pending' ? 'var(--pm-warning, #92400e)' : 'var(--pm-text-muted)'
  }

  // El texto solo cuenta como «guardado» cuando la escritura se confirma; ver
  // contentAutosaver. `serverDSL` es lo que tiene el servidor; `pendingContent`,
  // lo que quedó en la cola local si se escribió sin red.
  contentSaver = createContentAutosaver({
    initialContent: serverDSL,
    pendingContent,
    hasSesion: () => Boolean(sesionId),
    save: () => _autoSave(true, false, { contentOnly: isSessionRegistered }),
    onStatus: (status) => _renderContentStatus(status),
  })
  _cleanups.push(() => contentSaver.destroy())

  // Panel de registros en vivo (solo lectura). Declarado antes del editor: su
  // `onChange` inicial puede dispararse durante el montaje.
  let bitacoraPanel = null
  let bitacoraTimer = null
  const _scheduleBitacora = (value) => {
    clearTimeout(bitacoraTimer)
    bitacoraTimer = setTimeout(() => bitacoraPanel?.update(value), 250)
  }

  const dslSection = createDslSection(container, {
    initialContent: dslContent,
    claseId,
    onEditorChange: (value) => {
      dslContent = value
      // El editor emite `onChange` también al montarse y al inyectarle texto
      // (IA, estructura, borrador recuperado): el autosaver ignora lo que ya
      // está persistido y no crea sesiones vacías.
      contentSaver.change(value)
      _scheduleBitacora(value)
    },
  })
  const editor = dslSection.getEditor()
  _cleanups.push(() => dslSection.getToolbar()?.destroy())
  const editorContainer = container.querySelector('#pm-dsl-editor-container')

  // Salir del editor —o de la vista— persiste ya, sin esperar el debounce de 2 s.
  const _flushContenido = () => {
    contentSaver.flush().catch((err) => console.warn('[asistencia] Error al guardar contenido:', err))
  }
  editorContainer?.querySelector('#pm-dsl-editable')?.addEventListener('blur', _flushContenido)
  _cleanups.push(_flushContenido)

  _renderContentStatus(contentSaver.getStatus())

  // Al reconectar, `main-maestros` drena la cola y avisa: si el texto ya no está
  // en la cola, el servidor lo tiene.
  async function _onSyncComplete() {
    const pending = await loadPendingSessionContent({ sesionId, claseId, fecha: fechaHoy })
    if (!pending) contentSaver.markSynced()
    else if (pending.fallido) contentSaver.recordFailure()
  }
  window.addEventListener('pm:sync-complete', _onSyncComplete)
  _cleanups.push(() => window.removeEventListener('pm:sync-complete', _onSyncComplete))

  // === Generar Informe Modal ===
  const informeModal = createGenerarInformeModal(container, {
    onAceptar: (texto) => {
      editor.setValue(texto)
    },
  })

  let lessonReviewDisposed = false
  editor.setContext({
    claseId,
    getAlumnos: () => alumnos,
    getPresentes: () => alumnos.filter(a => isLessonPresent(estado[a.id])),
  })
  bitacoraPanel = createBitacoraPanel(editorContainer.parentNode, {
    getAlumnos: () => alumnos,
    getEstado: () => estado,
  })
  _cleanups.push(() => { clearTimeout(bitacoraTimer); bitacoraPanel?.destroy(); bitacoraPanel = null })
  bitacoraPanel.update(editor.getValue())
  const lessonReview = createLessonReviewPanel(editorContainer.parentNode, {
    getAlumnos: () => alumnos,
    getEstado: () => estado,
    getContent: () => editor.getValue(),
    onConfirm: async ({ dsl, evaluate }) => {
      editor.setValue(dsl)
      const result = await _autoSave(true, false, { contentOnly: isSessionRegistered })
      if (lessonReviewDisposed) return false
      if (result !== 'saved') {
        AppToast.warning('Contenido conservado; pendiente de sincronizar. Evalúa cuando se complete el guardado.')
        return true
      }
      AppToast.success('Contenido y destinatarios confirmados.')
      if (evaluate) await openPresentRatings({ prepared: true })
      return true
    },
  })
  _cleanups.push(() => { lessonReviewDisposed = true; lessonReview.destroy() })

  // === Curriculum Proposal Panel ===
  const curricPanel = createCurriculumProposalPanel(
    container.querySelector('#pm-planificacion-dropdown') || container,
    {
      onAdopt: async ({ instrumento, nivel, resumen, pilares }) => {
        try {
          const { curriculo, allObjetivos } = await adoptarPropuesta({
            instrumento,
            nivel,
            descripcion: resumen,
            pilares,
          })
          const { linked } = await linkProgresosToObjetivos({ claseId, objetivos: allObjetivos })
          const msg =
            linked > 0
              ? `Plan creado · ${linked} registro${linked !== 1 ? 's' : ''} vinculado${linked !== 1 ? 's' : ''}`
              : 'Plan curricular creado correctamente.'
          AppToast.success(msg)
        } catch (err) {
          AppToast.error('Error al crear el plan: ' + err.message)
        }
      },
      onCancel: () => { },
    },
  )

  dslSection.initToolbar({
    onImproveClick: async (text) => {
      const informeBtn = container.querySelector('#btn-generar-informe')
      if (informeBtn) informeBtn.disabled = true
      try {
        const improved = await improveText(text)
        informeModal.open({ original: text, improved })
      } catch (err) {
        AppToast.error('Error al generar informe: ' + err.message)
      } finally {
        if (informeBtn) informeBtn.disabled = false
      }
    },
    onAnalyzeClick: async (text) => {
      const attendanceAtAnalysis = { ...estado }
      const sourceSignature = attendanceSignature(alumnos, attendanceAtAnalysis)
      const [analysisResult, ratingsResult] = await Promise.allSettled([
        reviewLessonObservation(text, { roster: alumnos, attendance: attendanceAtAnalysis }),
        sesionId ? getValoracionesSesion(sesionId) : Promise.resolve([]),
      ])
      if (analysisResult.status !== 'fulfilled') {
        AppToast.error('No se pudo revisar el contenido. Tu texto sigue intacto.')
        return
      }
      const proposal = analysisResult.value
      const presentIds = alumnos.filter(a => isLessonPresent(attendanceAtAnalysis[a.id])).map(a => a.id)
      const existing = ratingsResult.status === 'fulfilled' ? ratingsResult.value : null
      const graded = new Set((existing || []).filter(row => row.valoracion !== null && row.valoracion !== undefined).map(row => row.alumno_id))
      proposal.ratingSummary = existing
        ? `${presentIds.filter(id => !graded.has(id)).length} de ${presentIds.length} presentes sin evaluar.`
        : 'No se pudieron consultar las valoraciones guardadas. El contenido se puede revisar igualmente.'
      if (attendanceSignature(alumnos, estado) !== sourceSignature) {
        AppToast.warning('La asistencia cambió durante el análisis. Pulsa IA otra vez.')
        return
      }
      if (lessonReviewDisposed) return
      if (editor.getValue() !== text) {
        AppToast.warning('El texto cambió mientras se analizaba. Pulsa IA otra vez para revisar la versión actual.')
        return
      }
      lessonReview.open(proposal)
    },
  })

  // === Grade Panel (Calificación con Estrellas y Deuda Pedagógica) ===
  const gradePanel = createGradePanel(container, {
    alumnos,
    estado,
    claseId,
    sesionId,
    rutaId,
    onGraded: () => {
      _updateProgress()
      if (typeof AppToast !== 'undefined' && AppToast) {
        AppToast.success('Calificaciones pedagógicas actualizadas.')
      }
    },
  })
  _cleanups.push(() => gradePanel.destroy())

  // === Planification Card ===
  const toolbar = dslSection.getToolbar()
  planificationCard = createPlanificationCard(container, {
    claseId,
    clase,
    maestro,
    fechaHoy,
    rutaId,
    editor,
    onIndicadorSelect: (ind) => {
      editor.insertText(`[${ind.nombre}] `)
      if (toolbar) toolbar.setContext({ indicadorActivo: ind.nombre })
      const obsBtn = container.querySelector('#btn-guardar-obs')
      if (obsBtn) obsBtn.style.display = ''
      // Open grade modal with 1-5 stars for present students
      gradePanel.open({
        id: ind.id,
        indicator_id: ind.id,
        topic: ind.nombre,
        clase_id: claseId,
      })
    },
    getSessionState: () => ({
      isRegistered: isSessionRegistered,
      hasContent: Boolean(dslContent && dslContent.trim()),
      sessionId: sesionId,
    }),
    getDslContent: () => editor.getValue(),
  })
  _cleanups.push(() => planificationCard.destroy())

  // === Modal de Gestión de Malla Curricular y Planificación ===
  async function _abrirModalGestionMalla() {
    const backdrop = document.createElement('div')
    backdrop.className = 'igm-backdrop'
    backdrop.style.zIndex = '10000'

    backdrop.innerHTML = `
      <div class="igm-modal" role="dialog" aria-modal="true" aria-label="Gestión de Planificación Académica" style="max-width: 580px; width: 95vw;">
        <div class="igm-header">
          <div>
            <div class="igm-breadcrumb">PLANIFICACIÓN ACADÉMICA</div>
            <h3 style="margin: 2px 0 0; font-size: 1.15rem; font-weight: 800;">Gestión de Malla Curricular</h3>
          </div>
          <button class="igm-close" aria-label="Cerrar"><i class="bi bi-x-lg"></i></button>
        </div>
        <div class="igm-body" id="pm-malla-modal-body" style="padding: 1.25rem;">
          <div class="text-center py-4 text-muted">
            <div class="spinner-border spinner-border-sm text-primary me-2" role="status"></div>
            <span>Cargando datos curriculares...</span>
          </div>
        </div>
      </div>
    `
    document.body.appendChild(backdrop)

    const closeModal = () => backdrop.remove()
    backdrop.querySelector('.igm-close')?.addEventListener('click', closeModal)
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal()
    })

    const modalBody = backdrop.querySelector('#pm-malla-modal-body')

    try {
      const { data: routeData } = await supabase
        .from('maestro_routes')
        .select(`
          id, nombre,
          unidades:maestro_unidades(
            id, orden, nombre,
            objetivos:maestro_objetivos(
              id, orden, nombre,
              indicadores:maestro_indicadores(id, orden, nombre)
            )
          )
        `)
        .eq('clase_id', claseId)
        .maybeSingle()

      const { data: evaluationsData } = await supabase
        .from('evaluacion_indicador')
        .select('maestro_indicador_id, alumno_id, nota, recovery_status')
        .eq('clase_id', claseId)
        .then((res) => res.data || [])
        .catch(() => [])

      const evalCountByInd = {}
      const masteredCountByInd = {}
      ;(evaluationsData || []).forEach((ev) => {
        const iid = ev.maestro_indicador_id
        evalCountByInd[iid] = (evalCountByInd[iid] || 0) + 1
        if (ev.nota >= 5 || ev.recovery_status === 'recuperado' || ev.recovery_status === 'passed') {
          masteredCountByInd[iid] = (masteredCountByInd[iid] || 0) + 1
        }
      })

      const allIndicadores = []
      if (routeData && Array.isArray(routeData.unidades)) {
        const sortedUnidades = [...routeData.unidades].sort((a, b) => (a.orden || 0) - (b.orden || 0))
        sortedUnidades.forEach((u) => {
          const sortedObjetivos = [...(u.objetivos || [])].sort((a, b) => (a.orden || 0) - (b.orden || 0))
          sortedObjetivos.forEach((o) => {
            const sortedIndicadores = [...(o.indicadores || [])].sort((a, b) => (a.orden || 0) - (b.orden || 0))
            sortedIndicadores.forEach((ind) => {
              const evalCount = evalCountByInd[ind.id] || 0
              const masteredCount = masteredCountByInd[ind.id] || 0
              const totalAlumnos = alumnos.length
              let status = 'none'
              if (masteredCount >= totalAlumnos && totalAlumnos > 0) {
                status = 'double'
              } else if (evalCount > 0) {
                status = 'single'
              }

              allIndicadores.push({
                ...ind,
                unidadId: u.id,
                unidadNombre: u.nombre,
                objetivoId: o.id,
                objetivoNombre: o.nombre,
                breadcrumb: `${u.nombre} › ${o.nombre}`,
                evalCount,
                masteredCount,
                totalAlumnos,
                status,
              })
            })
          })
        })
      }

      if (allIndicadores.length === 0) {
        modalBody.innerHTML = `
          <div style="text-align: center; padding: 1.5rem 0.5rem;">
            <div style="width: 52px; height: 52px; border-radius: 16px; background: rgba(59, 130, 246, 0.1); color: var(--pm-primary); display: inline-flex; align-items: center; justify-content: center; font-size: 1.75rem; margin-bottom: 1rem;">
              <i class="bi bi-diagram-3"></i>
            </div>
            <h4 style="font-size: 1.05rem; font-weight: 800; margin-bottom: 0.4rem;">Sin Malla Curricular</h4>
            <p style="font-size: 0.82rem; color: var(--pm-text-muted); max-width: 380px; margin: 0 auto 1.5rem; line-height: 1.45;">
              Esta clase aún no tiene indicadores ni objetivos pedagógicos configurados en su ruta de aprendizaje.
            </p>
            <button type="button" class="btn btn-primary" id="pm-btn-modal-crear-malla" style="font-weight: 700; border-radius: 12px; padding: 0.65rem 1.25rem;">
              <i class="bi bi-pencil-square me-1"></i> Diseñar Malla Curricular
            </button>
          </div>
        `
        modalBody.querySelector('#pm-btn-modal-crear-malla')?.addEventListener('click', () => {
          closeModal()
          openTeacherRouteBuilder({
            maestroId: maestro?.id || maestroIdSesion,
            claseId,
            route: routeData || null,
            onSaved: async () => {
              if (planificationCard?.refreshTree) await planificationCard.refreshTree()
            },
          })
        })
        return
      }

      const storageKey = `pm_active_ind_${claseId}`
      let currentIndId = null
      try { currentIndId = localStorage.getItem(storageKey) } catch (_) {}
      let currentInd = allIndicadores.find((i) => i.id === currentIndId) || allIndicadores[0]

      function renderModalContent() {
        modalBody.innerHTML = `
          <!-- Tarjeta de Indicador Activo de Hoy -->
          <div style="background: linear-gradient(135deg, rgba(79, 70, 229, 0.08) 0%, rgba(59, 130, 246, 0.05) 100%); border: 1px solid rgba(79, 70, 229, 0.25); border-radius: 14px; padding: 1rem 1.15rem; margin-bottom: 1.25rem;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
              <span style="font-size: 0.68rem; font-weight: 800; text-transform: uppercase; color: var(--pm-primary); letter-spacing: 0.5px;">
                <i class="bi bi-bullseye"></i> Indicador activo de hoy
              </span>
              <span style="font-size: 0.72rem; font-weight: 700; padding: 2px 8px; border-radius: 20px; background: ${currentInd.status === 'double' ? 'rgba(34, 197, 94, 0.15); color: #16a34a;' : currentInd.status === 'single' ? 'rgba(234, 179, 8, 0.15); color: #ca8a04;' : 'rgba(148, 163, 184, 0.15); color: #64748b;'}">
                ${currentInd.status === 'double' ? '✅ Dominado' : currentInd.status === 'single' ? '🟡 Evaluado' : '⚪ Pendiente'}
              </span>
            </div>
            <div style="font-size: 1.05rem; font-weight: 800; color: var(--pm-text, #0f172a); line-height: 1.35; margin-bottom: 0.25rem;">
              🎯 ${escHTML(currentInd.nombre)}
            </div>
            ${currentInd.breadcrumb ? `<div style="font-size: 0.78rem; font-weight: 600; color: var(--pm-text-muted, #64748b); margin-bottom: 0.85rem;">${escHTML(currentInd.breadcrumb)}</div>` : ''}
            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
              <button type="button" class="btn btn-warning btn-sm" id="pm-modal-btn-evaluar-hoy" style="font-weight: 700; border-radius: 10px; display: inline-flex; align-items: center; gap: 6px;">
                <i class="bi bi-star-fill"></i> Evaluar alumnos (1 tap)
              </button>
              <button type="button" class="btn btn-outline-secondary btn-sm" id="pm-modal-btn-cambiar-ind" style="font-weight: 700; border-radius: 10px; display: inline-flex; align-items: center; gap: 6px;">
                <i class="bi bi-arrow-left-right"></i> Cambiar tema de hoy
              </button>
            </div>
          </div>

          <!-- Opciones de Gestión de la Malla y Seguimiento -->
          <div style="display: flex; flex-direction: column; gap: 0.65rem;">
            <button type="button" class="pm-modal-action-row" id="pm-modal-btn-editar-malla" style="display: flex; align-items: center; gap: 0.85rem; padding: 0.85rem 1rem; border-radius: 12px; border: 1px solid var(--pm-border, rgba(255,255,255,0.1)); background: var(--pm-surface-2, rgba(255,255,255,0.03)); color: inherit; text-align: left; cursor: pointer; width: 100%; transition: all 0.2s;">
              <div style="width: 38px; height: 38px; border-radius: 10px; background: rgba(99, 102, 241, 0.15); color: #818cf8; display: flex; align-items: center; justify-content: center; font-size: 1.2rem; flex-shrink: 0;">
                <i class="bi bi-diagram-3-fill"></i>
              </div>
              <div style="flex: 1;">
                <div style="font-weight: 700; font-size: 0.9rem;">Diseñar / Modificar Malla Curricular</div>
                <div style="font-size: 0.74rem; color: var(--pm-text-muted);">Ajustar unidades, objetivos pedagógicos e indicadores.</div>
              </div>
              <i class="bi bi-chevron-right text-muted"></i>
            </button>

            <button type="button" class="pm-modal-action-row" id="pm-modal-btn-mapa-rutas" style="display: flex; align-items: center; gap: 0.85rem; padding: 0.85rem 1rem; border-radius: 12px; border: 1px solid var(--pm-border, rgba(255,255,255,0.1)); background: var(--pm-surface-2, rgba(255,255,255,0.03)); color: inherit; text-align: left; cursor: pointer; width: 100%; transition: all 0.2s;">
              <div style="width: 38px; height: 38px; border-radius: 10px; background: rgba(16, 185, 129, 0.15); color: #34d399; display: flex; align-items: center; justify-content: center; font-size: 1.2rem; flex-shrink: 0;">
                <i class="bi bi-signpost-2-fill"></i>
              </div>
              <div style="flex: 1;">
                <div style="font-weight: 700; font-size: 0.9rem;">Mapa de Recorrido Pedagógico</div>
                <div style="font-size: 0.74rem; color: var(--pm-text-muted);">Visualizar árbol de ruta, estrellas acumuladas y prelaciones.</div>
              </div>
              <i class="bi bi-chevron-right text-muted"></i>
            </button>

            <button type="button" class="pm-modal-action-row" id="pm-modal-btn-mapa-calor" style="display: flex; align-items: center; gap: 0.85rem; padding: 0.85rem 1rem; border-radius: 12px; border: 1px solid var(--pm-border, rgba(255,255,255,0.1)); background: var(--pm-surface-2, rgba(255,255,255,0.03)); color: inherit; text-align: left; cursor: pointer; width: 100%; transition: all 0.2s;">
              <div style="width: 38px; height: 38px; border-radius: 10px; background: rgba(245, 158, 11, 0.15); color: #fbbf24; display: flex; align-items: center; justify-content: center; font-size: 1.2rem; flex-shrink: 0;">
                <i class="bi bi-grid-3x3-gap-fill"></i>
              </div>
              <div style="flex: 1;">
                <div style="font-weight: 700; font-size: 0.9rem;">Mapa de Calor y Deudas Pedagógicas</div>
                <div style="font-size: 0.74rem; color: var(--pm-text-muted);">Matriz visual por alumno, notas 1-5 y exoneración de deudas.</div>
              </div>
              <i class="bi bi-chevron-right text-muted"></i>
            </button>
          </div>
        `

        modalBody.querySelector('#pm-modal-btn-evaluar-hoy')?.addEventListener('click', () => {
          closeModal()
          if (editor) editor.insertText(`[${currentInd.nombre}] `)
          if (toolbar) toolbar.setContext({ indicadorActivo: currentInd.nombre })
          const obsBtn = container.querySelector('#btn-guardar-obs')
          if (obsBtn) obsBtn.style.display = ''

          gradePanel.open({
            id: currentInd.id,
            indicator_id: currentInd.id,
            topic: currentInd.nombre,
            clase_id: claseId,
          })
        })

        modalBody.querySelector('#pm-modal-btn-cambiar-ind')?.addEventListener('click', () => {
          _abrirQuickPickerIndicador(routeData, allIndicadores, currentInd, (selectedInd) => {
            currentInd = selectedInd
            try { localStorage.setItem(storageKey, selectedInd.id) } catch (_) {}
            renderModalContent()
            if (planificationCard?.refreshTree) planificationCard.refreshTree()
            if (typeof AppToast !== 'undefined' && AppToast) {
              AppToast.info(`Indicador de hoy: ${selectedInd.nombre}`)
            }
          })
        })

        modalBody.querySelector('#pm-modal-btn-editar-malla')?.addEventListener('click', () => {
          closeModal()
          openTeacherRouteBuilder({
            maestroId: maestro?.id || maestroIdSesion,
            claseId,
            route: routeData || null,
            onSaved: async () => {
              if (planificationCard?.refreshTree) await planificationCard.refreshTree()
            },
          })
        })

        modalBody.querySelector('#pm-modal-btn-mapa-rutas')?.addEventListener('click', async () => {
          closeModal()
          await abrirMapaDeRutas(claseId, maestro, fechaHoy)
        })

        modalBody.querySelector('#pm-modal-btn-mapa-calor')?.addEventListener('click', async () => {
          closeModal()
          await abrirModalMapaDeCalor(clase || { id: claseId, nombre: clase?.nombre || 'Clase' })
        })
      }

      renderModalContent()
    } catch (err) {
      console.warn('[asistenciaView] Error configurando modal de gestión de malla:', err)
      modalBody.innerHTML = `
        <div class="alert alert-danger" role="alert" style="font-size:0.85rem;">
          No se pudieron cargar los datos de la planificación: ${escHTML(err?.message || 'Error desconocido')}
        </div>
      `
    }
  }

  function _abrirQuickPickerIndicador(routeData, indicadores, currentInd, onSelect) {
    const backdrop = document.createElement('div')
    backdrop.className = 'igm-backdrop'
    backdrop.style.zIndex = '10001'

    const unidades = routeData?.unidades || []

    backdrop.innerHTML = `
      <div class="igm-modal" role="dialog" aria-modal="true" aria-label="Seleccionar Indicador de Hoy" style="max-width: 560px; width: 95vw;">
        <div class="igm-header">
          <div>
            <div class="igm-breadcrumb">SELECCIÓN PEDAGÓGICA</div>
            <h3 style="margin: 0; font-size: 1.15rem; font-weight: 800;">¿Qué indicador trabajarás hoy?</h3>
            <p style="margin: 4px 0 0; font-size: 0.78rem; color: var(--pm-text-muted);">
              Escoge Unidad y Objetivo para revisar el estado del indicador y evaluar en clase.
            </p>
          </div>
          <button class="igm-close" aria-label="Cerrar"><i class="bi bi-x-lg"></i></button>
        </div>
        <div class="igm-body" style="padding: 1rem 1.25rem; max-height: 65vh; overflow-y: auto;">
          <!-- Cascading Filters: Unidad y Objetivo -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; margin-bottom: 0.75rem;">
            <div>
              <label for="quick-unit-select" style="display: block; font-size: 0.72rem; font-weight: 700; color: var(--pm-text-muted); margin-bottom: 3px;">
                <i class="bi bi-folder2"></i> UNIDAD
              </label>
              <select id="quick-unit-select" class="form-select form-select-sm rounded-3" style="background:var(--pm-surface); color:var(--pm-text); border-color:var(--pm-border); font-size: 0.8rem;">
                <option value="all">Todas las Unidades (${unidades.length})</option>
                ${unidades.map((u, idx) => `<option value="${u.id}">${idx + 1}. ${escHTML(u.nombre)}</option>`).join('')}
              </select>
            </div>
            <div>
              <label for="quick-obj-select" style="display: block; font-size: 0.72rem; font-weight: 700; color: var(--pm-text-muted); margin-bottom: 3px;">
                <i class="bi bi-bullseye"></i> OBJETIVO
              </label>
              <select id="quick-obj-select" class="form-select form-select-sm rounded-3" style="background:var(--pm-surface); color:var(--pm-text); border-color:var(--pm-border); font-size: 0.8rem;">
                <option value="all">Todos los Objetivos</option>
              </select>
            </div>
          </div>

          <div style="position: relative; margin-bottom: 0.85rem;">
            <input type="text" id="quick-ind-search" class="form-control form-control-sm rounded-3" placeholder="Filtrar por texto de indicador..." style="background:var(--pm-surface); color:var(--pm-text); border-color:var(--pm-border); padding-left: 2rem;" />
            <i class="bi bi-search" style="position: absolute; left: 0.7rem; top: 50%; transform: translateY(-50%); font-size: 0.75rem; color: var(--pm-text-muted);"></i>
          </div>

          <!-- Indicator list with state badges -->
          <div id="quick-ind-list" style="display: flex; flex-direction: column; gap: 0.5rem;"></div>
        </div>
      </div>
    `

    document.body.appendChild(backdrop)

    const closeModal = () => backdrop.remove()
    backdrop.querySelector('.igm-close')?.addEventListener('click', closeModal)
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal()
    })

    const unitSelect = backdrop.querySelector('#quick-unit-select')
    const objSelect = backdrop.querySelector('#quick-obj-select')
    const searchInput = backdrop.querySelector('#quick-ind-search')
    const listEl = backdrop.querySelector('#quick-ind-list')

    function updateObjectiveOptions() {
      const selectedUnitId = unitSelect.value
      let relevantObjectives = []
      if (selectedUnitId === 'all') {
        unidades.forEach((u) => {
          (u.objetivos || []).forEach((o) => {
            relevantObjectives.push({ ...o, unitName: u.nombre })
          })
        })
      } else {
        const u = unidades.find((unit) => unit.id === selectedUnitId)
        if (u) relevantObjectives = u.objetivos || []
      }

      objSelect.innerHTML = `<option value="all">Todos los Objetivos (${relevantObjectives.length})</option>` +
        relevantObjectives.map((o) => `<option value="${o.id}">${escHTML(o.nombre)}</option>`).join('')
    }

    function renderFilteredIndicators() {
      const selectedUnitId = unitSelect.value
      const selectedObjId = objSelect.value
      const query = (searchInput.value || '').toLowerCase().trim()

      const filtered = indicadores.filter((ind) => {
        if (selectedUnitId !== 'all' && ind.unidadId !== selectedUnitId) return false
        if (selectedObjId !== 'all' && ind.objetivoId !== selectedObjId) return false
        if (query) {
          const matchText = `${ind.nombre} ${ind.breadcrumb || ''}`.toLowerCase()
          if (!matchText.includes(query)) return false
        }
        return true
      })

      if (filtered.length === 0) {
        listEl.innerHTML = `
          <div style="text-align:center; padding: 2rem 1rem; color: var(--pm-text-muted); font-size: 0.85rem;">
            <i class="bi bi-search" style="font-size: 1.5rem; display: block; margin-bottom: 0.5rem; opacity: 0.5;"></i>
            No hay indicadores para la unidad y objetivo seleccionados.
          </div>
        `
        return
      }

      listEl.innerHTML = filtered.map((ind) => {
        const isCurrent = ind.id === currentInd?.id
        let statusBadge = ''
        if (ind.status === 'double') {
          statusBadge = `<span style="display:inline-flex; align-items:center; gap:3px; background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3); border-radius:12px; padding:2px 8px; font-size:0.7rem; font-weight:700;">👑 Dominado (${ind.masteredCount}/${ind.totalAlumnos})</span>`
        } else if (ind.status === 'single') {
          statusBadge = `<span style="display:inline-flex; align-items:center; gap:3px; background:rgba(59,130,246,0.15); color:#3b82f6; border:1px solid rgba(59,130,246,0.3); border-radius:12px; padding:2px 8px; font-size:0.7rem; font-weight:700;">⭐ Evaluado (${ind.evalCount}/${ind.totalAlumnos})</span>`
        } else {
          statusBadge = `<span style="display:inline-flex; align-items:center; gap:3px; background:rgba(255,255,255,0.06); color:var(--pm-text-muted); border:1px solid var(--pm-border); border-radius:12px; padding:2px 8px; font-size:0.7rem; font-weight:600;">⚪ Pendiente</span>`
        }

        return `
          <button type="button" class="quick-ind-item ${isCurrent ? 'active' : ''}" data-ind-id="${ind.id}" style="
            text-align: left;
            background: ${isCurrent ? 'rgba(79, 70, 229, 0.12)' : 'var(--pm-surface-2, rgba(0,0,0,0.02))'};
            border: 1px solid ${isCurrent ? 'var(--pm-primary, #4f46e5)' : 'var(--pm-border, #e2e8f0)'};
            border-radius: 12px;
            padding: 0.75rem 0.95rem;
            cursor: pointer;
            transition: all 0.15s ease;
          ">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem;">
              <div style="flex:1; min-width:0;">
                <div style="font-size: 0.88rem; font-weight: 700; color: var(--pm-text); line-height: 1.35;">
                  ${isCurrent ? '🎯 ' : ''}${escHTML(ind.nombre)}
                </div>
                ${ind.breadcrumb ? `<div style="font-size: 0.72rem; color: var(--pm-text-muted); margin-top: 3px;"><i class="bi bi-diagram-2"></i> ${escHTML(ind.breadcrumb)}</div>` : ''}
              </div>
              <div style="flex-shrink:0;">
                ${statusBadge}
              </div>
            </div>
          </button>
        `
      }).join('')

      listEl.querySelectorAll('.quick-ind-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          const iid = btn.dataset.indId
          const found = indicadores.find((i) => i.id === iid)
          if (found) {
            closeModal()
            onSelect(found)
          }
        })
      })
    }

    if (currentInd?.unidadId) {
      unitSelect.value = currentInd.unidadId
      updateObjectiveOptions()
      if (currentInd?.objetivoId) {
        objSelect.value = currentInd.objetivoId
      }
    } else {
      updateObjectiveOptions()
    }
    renderFilteredIndicators()

    unitSelect.addEventListener('change', () => {
      updateObjectiveOptions()
      renderFilteredIndicators()
    })
    objSelect.addEventListener('change', () => {
      renderFilteredIndicators()
    })
    searchInput.addEventListener('input', () => {
      renderFilteredIndicators()
    })
  }

  const btnManagePlanning = container.querySelector('#btn-manage-planning')
  if (btnManagePlanning) {
    btnManagePlanning.addEventListener('click', (e) => {
      e.stopPropagation()
      _abrirModalGestionMalla()
    })
  }

  let sessionRepertoirePanel
  if (!repertoireAdapter) {
    const unavailable = container.querySelector('#pm-session-repertoire')
    if (unavailable) unavailable.innerHTML = '<p class="session-repertoire-status" role="status">Repertorio no disponible.</p>'
  } else repertoireAdapter.listMontajes().then((montageOptions) => {
    sessionRepertoirePanel = renderSessionRepertoirePanel(container.querySelector('#pm-session-repertoire'), {
      sessionId: sesionId,
      adapter: repertoireAdapter,
      createdBy: maestroIdSesion,
      montajeOptions: montageOptions,
    })
    _cleanups.push(() => sessionRepertoirePanel.destroy())
  }).catch(() => { const unavailable = container.querySelector('#pm-session-repertoire'); if (unavailable) unavailable.innerHTML = '<p class="session-repertoire-status" role="alert">No se pudo cargar Repertorio trabajado.</p>' })



  // Wire "Proponer plan curricular" button
  const btnProponerCurriculo = container.querySelector('#btn-proponer-curriculo')
  if (btnProponerCurriculo) {
    btnProponerCurriculo.onclick = async () => {
      btnProponerCurriculo.disabled = true
      btnProponerCurriculo.innerHTML = '<i class="bi bi-hourglass-split"></i> Analizando...'

      try {
        const insights = await fetchInsights(claseId, 12)

        if (insights.registros.length === 0) {
          AppToast.error(
            'No hay registros de progreso suficientes en las últimas 12 semanas para generar una propuesta.',
          )
          return
        }

        const proposal = await proposeCurriculum(insights, {
          instrumento: clase?.instrumento || '',
          nivel: '',
          nombreClase: clase?.nombre || '',
        })

        curricPanel.open({
          pilares: proposal.pilares,
          resumen: proposal.resumen,
          instrumento: clase?.instrumento || '',
          nivel: '',
        })
      } catch (err) {
        AppToast.error('Error al generar propuesta: ' + err.message)
      } finally {
        btnProponerCurriculo.disabled = false
        btnProponerCurriculo.innerHTML =
          '<i class="bi bi-stars"></i> Proponer plan curricular con IA'
      }
    }
  }

  // === Ruta topic auto-injection ===
  const rutaTopicInjector = createRouteTopicAutoInjector(container, { editor, toolbar })
  const rutaTema = consumeRutaTema()
  rutaTopicInjector.inject(rutaTema, claseId)
  _cleanups.push(() => rutaTopicInjector.destroy())

  // === Modal de Justificación ===
  const _justifModal = createJustifModalManager(container, {
    sesionId,
    getSesionId: () => sesionId,
    claseId,
    fechaHoy,
    maestroId: maestro.id,
    guardarJustificacion,
    actualizarJustificacion,
    eliminarJustificacion,
    onJustifDeleted: (alumnoId) => {
      estado[alumnoId] = null
      delete justificaciones[alumnoId]
    },
    onJustifSaved: (alumnoId, savedRecord) => {
      estado[alumnoId] = 'J'
      justificaciones[alumnoId] = savedRecord
      studentList.render(alumnoId)
    },
    onJustifCancelled: (alumnoId, prevEstado) => {
      estado[alumnoId] = prevEstado !== undefined ? prevEstado : null
      studentList.render(alumnoId)
    },
    onRenderLista: (alumnoId) => studentList.render(alumnoId),
    onUpdateProgress: () => _updateProgress(),
    onAutoSave: (immediate) => _autoSave(immediate),
    onAnnounce: (msg) => announce(msg),
  })
  _cleanups.push(() => {
    try {
      _justifModal.close()
    } catch { /* ignore */ }
  })

  // === Auto-Draft Manager ===
  const _draftMgr = createAutoDraftManager(container, {
    getSesionId: () => sesionId,
    maestroId: maestroIdSesion,
    editor,
    sesionExistenteData,
    onDraftRecovered: (content) => {
      dslContent = content
      editor.setValue(content)
    },
  })
  _cleanups.push(() => _draftMgr.destroy())

  // === Academic Content Flow ===
  let activeClassEventId = null
  let activeLevel = null
  let academicPanelInstances = []
  const academicToolsContainer = container.querySelector('#pm-academic-tools')

  // Nota: Eliminamos la carga global de ContentSelectionPanel aquí
  // para evitar el error de studentId requerido.
  // El flujo ahora es 100% contextual al interactuar con un alumno.

  // === Evaluar presentes (valoración 0–5 por alumno) ===
  // sesionId se lee en cada apertura: la sesión puede crearse después de montar la vista.
  const presentRatingsPanel = createPresentRatingsPanel({
    getAlumnos: () => alumnos,
    getEstado: () => estado,
    getSesionId: () => sesionId,
    getContent: () => editor.getValue(),
    loadRatings: (id) => getValoracionesSesion(id),
    saveRatings: (id, items) => guardarValoracionesSesion(id, items, { actorId: maestro.user_id || null }),
  })
  async function openPresentRatings({ prepared = false } = {}) {
    try {
      if (!alumnos.some(a => isLessonPresent(estado[a.id]))) {
        AppToast.warning('Marca al menos un alumno presente para evaluar.')
        return
      }
      const result = prepared ? 'saved' : await _autoSave(true, false, { contentOnly: isSessionRegistered })
      if (result !== 'saved' || !sesionId) {
        AppToast.warning('La evaluación estará disponible cuando la asistencia se sincronice.')
        return
      }
      if (claseId) {
        await registrarAsistenciaBulk(alumnos.filter(a => estado[a.id]).map(a => ({
          clase_id: claseId, alumno_id: a.id, fecha: fechaHoy, estado: estado[a.id],
          registrado_por: maestro.user_id, sesion_clase_id: sesionId,
        })), { clase, maestroId: maestro.id || maestro.user_id || null, fecha: fechaHoy, sesionId })
      }
      if (!lessonReviewDisposed) await presentRatingsPanel.open()
    } catch (error) {
      AppToast.error('No se pudo preparar la evaluación: ' + error.message)
    }
  }
  container.querySelector('#btn-evaluar-presentes')?.addEventListener('click', openPresentRatings)
  _cleanups.push(() => presentRatingsPanel.destroy())

  const observationHistory = container.querySelector('#pm-signed-observations')
  let observationHistoryActive = true
  _cleanups.push(() => { observationHistoryActive = false })
  const refreshObservationHistory = async () => {
    try {
      const rows = await getSessionObservations(sesionId)
      if (observationHistoryActive && observationHistory) {
        observationHistory.innerHTML = renderSignedSessionObservations(rows)
      }
    } catch (error) {
      if (observationHistoryActive && observationHistory) {
        observationHistory.textContent = 'No se pudieron cargar las observaciones de la clase.'
      }
      console.warn('[asistencia] Error cargando observaciones:', error)
    }
  }
  refreshObservationHistory()

  // === Save Observation Button ===
  createObservationSaveButton(container, {
    getSesionId: () => sesionId,
    onObservationSaved: () => { refreshObservationHistory() },
    rutaId,
    sesionId,
    claseId,
    clase,
    maestro,
    maestroIdSesion,
    fechaHoy,
    alumnos,
    estado,
    planificationCard,
    editorContainer,
    getEditorValue: () => editor.getValue(),
    setEditorValue: (v) => editor.setValue(v),
    onDslContentClear: () => { dslContent = '' },
    activeClassEventId,
    activeLevel,
    claseNombre: clase?.nombre || 'Clase',
    onAppendModal: (el) => {
      const root = container.querySelector('.pm-asist-root')
      if (root) root.appendChild(el)
    },
    getRepertoireWorkId: () => sessionRepertoirePanel?.getSelectedWorkId?.(),
    linkObservationToRepertoire: (observationId, workId) => repertoireAdapter?.linkObservationToSessionRepertoire?.(observationId, workId),
  })

  // === Student List ===
  const studentList = createStudentList(container, {
    alumnos,
    estado,
    rutaId,
    canOpenProgressPanel: Boolean(claseId || rutaId),
    sesionId,
    fechaHoy,
    snapshots,
    justificaciones,
    obtenerJustificacion,
    exentosInstitucionales,
    isRotativa: clase?.tipo_clase === 'rotativa',
    onDeleteJustificacion: (alumnoId) => {
      delete justificaciones[alumnoId]
    },
    // `turno` llega como {dia, hora_inicio, hora_fin} (mismo shape que el
    // alumno en memoria) — se traduce a los nombres que espera el servicio.
    onTurnoChange: async (alumnoId, turno) => {
      const { actualizarTurnoAlumno } = await import('../services/maestroDataService.js')
      await actualizarTurnoAlumno(claseId, alumnoId, {
        dia: turno.dia,
        horaInicio: turno.hora_inicio,
        horaFin: turno.hora_fin,
      })
      const alumno = alumnos.find((a) => a.id === alumnoId)
      if (alumno) Object.assign(alumno, turno)
    },
    onEstadoChange: (id, newEstado) => {
      estado[id] = newEstado
      _updateProgress()
    },
    onOpenProgressPanel: (alumno) => {
      if (_activeStudentPanel) _activeStudentPanel.destroy()
      _activeStudentPanel = createStudentProgressPanel({
        alumno,
        rutaId,
        sessionId: sesionId,
        claseId,
        fecha: fechaHoy,
        horaInicio: horario?.hora_inicio || null,
        onProgressSaved: async () => {
          if (planificationCard?.refreshTree) {
            await planificationCard.refreshTree()
          }
        },
      })
      _activeStudentPanel.open()
      _cleanups.push(() => { if (_activeStudentPanel) _activeStudentPanel.destroy() })
    },
    onOpenEvaluationDrawer: (student, studentSnapshots) => {
      createEvaluationDrawer(container, {
        student,
        sessionId: sesionId,
        teacherId: maestro.id,
        snapshots: studentSnapshots,
      })
    },
    onOpenJustifModal: (alumno, justifExistente, prevEstado) => {
      _justifModal.open(alumno, justifExistente, prevEstado)
    },
    onAutoSave: (immediate) => _autoSave(immediate),
    onAnnounce: (msg) => announce(msg),
    onUpdateSnapshots: (newSnaps) => { snapshots.push(...newSnaps) },
  })
  _cleanups.push(() => studentList.destroy())
  let _activeStudentPanel = null

  // === Sync & Helpers ===
  function _updateProgress() {
    const counts = _getAttendanceCounts()
    if (bitacoraPanel) _scheduleBitacora(editor.getValue())
    if (headerComp?.updateCounts) {
      headerComp.updateCounts(counts)
    }

    const total = alumnos.length
    const marcados = counts.P + counts.J + counts.A
    const wrap = container.querySelector('#pm-progress-wrap')
    const fill = container.querySelector('#pm-progress-fill')
    const label = container.querySelector('#pm-progress-label')

    if (!wrap || !fill || !label) return

    if (marcados === 0) {
      wrap.style.display = 'none'
      return
    }
    wrap.style.display = 'flex'
    fill.style.width = `${(marcados / total) * 100}%`
    label.textContent = `${marcados}/${total}`
  }

  /**
   * @param {boolean} [immediate]
   * @param {boolean} [skipMutex]
   * @param {{ contentOnly?: boolean }} [opts] - `contentOnly`: sesión ya registrada;
   *   escribe solo el contenido para no devolverla a borrador.
   * @returns {Promise<'saved'|'queued'|undefined>} Resultado del guardado inmediato.
   */
  async function _autoSave(immediate = false, skipMutex = false, { contentOnly = false } = {}) {
    if (_saveTimer) clearTimeout(_saveTimer)

    const saveFn = async () => {
      const contenidoGuardado = dslContent || ''
      const asistencia = alumnos
        .filter((a) => estado[a.id])
        .map((a) => ({
          alumno_id: a.id,
          estado: estado[a.id],
        }))

      const fullPayload = {
        ...(sesionId ? {} : { clase_id: claseId }),
        // Titular preferido (maestroIdSesion): si esto lo guarda el suplente,
        // la fila sigue siendo la del titular — ver comentario junto a su
        // declaración más arriba.
        maestro_id: maestroIdSesion,
        fecha: fechaHoy,
        estado: 'pendiente',
        borrador: true,
        asistencia: asistencia || [],
        contenido: dslContent || '',
        // Solo se persiste si el maestro la confirmó. Sin confirmación va null:
        // la cobertura que lee la coordinación no se alimenta de inferencias.
        ...(categoriaTrabajo.codigo
          ? { node_codigo: categoriaTrabajo.codigo, node_origen: categoriaTrabajo.origen }
          : {}),
      }
      const payload = selectAutosavePayload({ contentOnly, payload: fullPayload })

      // Si se desmarcaron todos los alumnos y no hay contenido, eliminar borrador automáticamente para limpiar la fecha.
      // Nunca en modo solo-contenido: esa sesión ya está registrada.
      if (!contentOnly && asistencia.length === 0 && !(dslContent || '').trim() && sesionId) {
        try {
          await eliminarSesion(sesionId)
          sesionId = null
          localStorage.removeItem(`${localKey}_updated`)
          console.log('[asistencia] Borrador vaciado y eliminado automáticamente')
          contentSaver?.record(contenidoGuardado, 'saved')
          return 'saved'
        } catch (_err) {
          console.warn('[asistencia] Error al autolimpiar borrador:', _err)
        }
      }

      if (navigator.onLine) {
        try {
          if (!sesionId) {
            // Primera vez: INSERT directo para obtener el ID real
            const { data, error } = await supabase
              .from('sesiones_clase')
              .insert([payload])
              .select('id')
              .single()

            if (!error && data) {
              sesionId = data.id
              console.log('[asistencia] Nueva sesión creada:', sesionId)
              localStorage.setItem(`${localKey}_updated`, new Date().toISOString())
              contentSaver?.record(contenidoGuardado, 'saved')
              return 'saved'
            }
            throw error || new Error('No se pudo crear la sesión')
          } else {
            // Sesión existente: UPDATE directo (evita que la cola sobreescriba estado posterior)
            const { error } = await supabase
              .from('sesiones_clase')
              .update({ ...payload, updated_at: new Date().toISOString() })
              .eq('id', sesionId)

            if (!error) {
              localStorage.setItem(`${localKey}_updated`, new Date().toISOString())
              contentSaver?.record(contenidoGuardado, 'saved')
              return 'saved'
            }
            throw error
          }
        } catch (err) {
          console.warn('[asistencia] Fallo operación directa, usando cola offline:', err.message)
        }
      }

      // Fallback: cola offline (cuando offline o si falla la operación directa)
      let op = sesionId ? 'update' : 'insert'
      // `preservar`: es texto del maestro; si la sincronización falla no se descarta.
      await enqueue({
        tabla: 'sesiones_clase',
        operacion: op,
        payload: {
          ...(sesionId ? { id: sesionId } : {}),
          ...payload,
        },
        preservar: true,
      })
      localStorage.setItem(`${localKey}_updated`, new Date().toISOString())
      contentSaver?.record(contenidoGuardado, 'queued')
      return 'queued'
    }

    if (immediate) {
      if (skipMutex) {
        // Caller (button handler) already holds the mutex — run directly to avoid deadlock
        return await saveFn()
      }
      // Normal autosave: acquire mutex
      return await _saveMutex.run(saveFn)
    }
    // Schedule with mutex — deferred 2s, then acquire lock before executing
    _saveTimer = setTimeout(() => {
      _saveMutex.run(saveFn).catch((err) => {
        console.error('[asistencia] Autosave error:', err)
        contentSaver?.recordFailure()
      })
    }, 2000)
  }

  // Reportes Institucionales (PDF)
  const actionsContainer = container.querySelector('.pm-asist-actions-fixed')
  if (actionsContainer) {
    const btnReporteD = document.createElement('button')
    btnReporteD.id = 'btn-reporte-dia'
    btnReporteD.className = 'pm-asist-btn-obs'
    btnReporteD.innerHTML = '📄 Reporte'
    btnReporteD.title = 'Genera el Reporte Diario de Asistencia (PDF)'
    btnReporteD.style.flex = '1'
    btnReporteD.style.display = 'none'
    btnReporteD.addEventListener('click', async (e) => {
      e.preventDefault()
      if (!sesionId) return
      btnReporteD.disabled = true
      btnReporteD.innerHTML = '⏳...'
      const { generateDailyReport } = await import('../services/reportService.js');
      await generateDailyReport(sesionId)
      btnReporteD.disabled = false
      btnReporteD.innerHTML = '📄 Reporte'
    })
    const btnGuardar = actionsContainer.querySelector('#btn-guardar')
    actionsContainer.insertBefore(btnReporteD, btnGuardar)

    const btnResumenM = document.createElement('button')
    btnResumenM.id = 'btn-resumen-mes'
    btnResumenM.className = 'pm-asist-btn-obs'
    btnResumenM.innerHTML = '📊 Resumen'
    btnResumenM.title = 'Genera el Resumen Mensual de Asistencia (PDF)'
    btnResumenM.style.flex = '1'
    btnResumenM.style.display = 'none'
    const now = new Date()
    btnResumenM.addEventListener('click', async (e) => {
      e.preventDefault()
      if (!claseId) return
      btnResumenM.disabled = true
      btnResumenM.innerHTML = '⏳...'
      const { generateMonthlyAttendance } = await import('../services/reportService.js');
      await generateMonthlyAttendance(claseId, now.getFullYear(), now.getMonth() + 1)
      btnResumenM.disabled = false
      btnResumenM.innerHTML = '📊 Resumen'
    })
    actionsContainer.insertBefore(btnResumenM, btnGuardar)
  }

  container.querySelector('#btn-guardar').onclick = async () => {
    const btn = container.querySelector('#btn-guardar')
    const setSaveIcon = (icon, label) => {
      btn.innerHTML = '<i class="bi bi-' + icon + '" aria-hidden="true"></i>'
      btn.setAttribute('aria-label', label)
      btn.title = label
    }
    setSaveIcon('hourglass-split', 'Guardando sesión…')
    announce('Guardando sesión…')
    btn.disabled = true

    // Use mutex to serialize with autosave — prevents lost updates from concurrent saves
    await _saveMutex.run(async () => {
      try {
        // Build attendance array with required fields (sesion_clase_id will be added later once resolved)
        const asistencia = alumnos
          .filter((a) => estado[a.id])
          .map((a) => ({
            ...(claseId ? { clase_id: claseId } : {}),
            alumno_id: a.id,
            fecha: fechaHoy,
            estado: estado[a.id],
            registrado_por: maestro.user_id,
          }))

        const tieneAsistenciaMarcada = asistencia.length > 0
        const tieneContenido = dslContent && dslContent.trim().length > 0

        // Permitir guardar si hay asistencia marcada O contenido DSL no vacío
        if (!tieneAsistenciaMarcada && !tieneContenido) {
          throw new Error('Debes marcar asistencia o agregar contenido para guardar')
        }

        // 1. Guardar estado actual (asistencia y contenido)
        // skipMutex=true: button handler already holds the mutex, skip to prevent deadlock
        await _autoSave(true, true)

        // 1.1 Si sesionId sigue siendo null (nueva sesión), intentar obtenerla de Supabase
        // ya que _autoSave(true) acaba de encolar/insertar. El INSERT directo (online)
        // resuelve sesionId de inmediato dentro de _autoSave — este SELECT solo entra en
        // juego cuando ese INSERT cayó al fallback de cola offline (ver _autoSave arriba),
        // caso en el que la fila puede tardar un instante en quedar visible. Reintenta unas
        // veces antes de rendirse: sin esto, un guardado que coincide con ese fallback
        // dejaba sesionId en null silenciosamente y se saltaba el registro de asistencia
        // individual y el marcado de la sesión como "registrada" (pasos 1.5 y 2 abajo).
        if (!sesionId) {
          for (let intento = 0; intento < 3 && !sesionId; intento++) {
            if (intento > 0) await new Promise((r) => setTimeout(r, 400))
            const { data: sData } = await supabase
              .from('sesiones_clase')
              .select('id')
              .eq('clase_id', claseId)
              .eq('maestro_id', maestroIdSesion)
              .eq('fecha', fechaHoy)
              .maybeSingle()
            if (sData) sesionId = sData.id
          }
          if (!sesionId && navigator.onLine) {
            console.warn(
              '[asistencia] No se pudo resolver sesionId tras 3 intentos — la asistencia individual y el cierre de sesión quedarán pendientes del próximo guardado.',
            )
          }
        }

        // 1.5 Registrar asistencias individuales en la tabla asistencias
        // Se saltea para sesiones emergentes (sin clase_id) porque el jsonb
        // `asistencia` en sesiones_clase ya persiste los datos.
        if (tieneAsistenciaMarcada && claseId) {
          try {
            const asistenciaConSesion = asistencia.map((a) => ({
              ...a,
              ...(sesionId && { sesion_clase_id: sesionId }),
            }))
            await registrarAsistenciaBulk(asistenciaConSesion, {
              clase,
              maestroId: maestro.id || maestro.user_id || null,
              fecha: fechaHoy,
              sesionId: sesionId || null,
            })
            console.log(
              '[asistencia] Registradas asistencias individuales:',
              asistenciaConSesion.length,
            )
          } catch (bulkErr) {
            console.error('[asistencia] Error registrando asistencias en bulk:', bulkErr)
            // Bug #10: si falla (offline/sin sesionId), encolar para sync posterior
            if (!navigator.onLine || !sesionId) {
              console.warn('[asistencia] Encolando asistencias para sync offline...')
              for (const a of asistencia) {
                await enqueue({
                  tabla: 'asistencias',
                  operacion: 'upsert',
                  payload: {
                    clase_id: claseId,
                    alumno_id: a.alumno_id,
                    fecha: fechaHoy,
                    estado: a.estado,
                    registrado_por: maestro.user_id,
                    ...(sesionId ? { sesion_clase_id: sesionId } : {}),
                  },
                })
              }
            } else {
              throw new Error(
                'No se pudieron registrar las asistencias individuales: ' + bulkErr.message,
              )
            }
          }
        }

        // 2. Si hay sesión existente, marcarla como registrada (borrador = false)
        if (sesionId && (tieneAsistenciaMarcada || tieneContenido)) {
          // Re-build asistencia array to ensure it's synchronized
          const asistenciaActualizada = alumnos
            .filter((a) => estado[a.id])
            .map((a) => ({
              alumno_id: a.id,
              estado: estado[a.id],
            }))

          // Intentar con 'registrada' primero (requiere migración 010)
          let { error } = await supabase
            .from('sesiones_clase')
            .update({
              borrador: false,
              estado: 'registrada',
              asistencia: asistenciaActualizada,
              contenido: dslContent || '',
              updated_at: new Date().toISOString(),
            })
            .eq('id', sesionId)
            .select()

          // Fallback: si el CHECK constraint no acepta 'registrada', usar 'cerrada'
          if (error) {
            console.warn(
              'estado "registrada" no permitido, usando fallback "cerrada":',
              error.message,
            )
            const { error: err2 } = await supabase
              .from('sesiones_clase')
              .update({
                borrador: false,
                estado: 'cerrada',
                asistencia: asistenciaActualizada,
                contenido: dslContent || '',
                updated_at: new Date().toISOString(),
              })
              .eq('id', sesionId)
              .select()

            if (err2) {
              // Último intento: solo borrador sin cambiar estado
              console.warn(
                'Fallback "cerrada" también falló, actualizando solo borrador:',
                err2.message,
              )
              const { error: err3 } = await supabase
                .from('sesiones_clase')
                .update({
                  borrador: false,
                  asistencia: asistenciaActualizada,
                  contenido: dslContent || '',
                  updated_at: new Date().toISOString(),
                })
                .eq('id', sesionId)

              // Si los 3 intentos fallan, la sesión no quedó guardada de verdad —
              // antes esto se tragaba en silencio y el botón igual mostraba
              // "✓ Guardado", dejando al maestro creyendo que su registro se
              // persistió cuando en realidad nada llegó a la base de datos.
              if (err3) {
                throw new Error(
                  `No se pudo guardar la sesión: ${err3.message}`,
                )
              }
            }
          }

          // Invalidar cache y vistas para que se actualicen
          invalidateClasesCache()
          navInvalidateView('hoy')
          invalidateCalendarioViews()
          navInvalidateView('metricas')
          fetchNotificaciones().catch((e) =>
            console.warn('[asistenciaView] Error al actualizar notificaciones:', e),
          )
          if (tieneContenido && dslContent !== lastSignedContent) {
            await saveObservation(sesionId, maestroIdSesion, dslContent, {}, null, null, {
              clase,
              actorMaestroId: maestro.id,
              actorNombre: maestro.nombre_completo || maestro.nombre || null,
              maestroUserId: maestro.user_id || null,
              fechaHoy,
            })
            lastSignedContent = dslContent
            await refreshObservationHistory()
          }
          isSessionRegistered = true
          contentSaver?.record(dslContent || '', 'saved')
          if (planificationCard?.refreshTree) {
            await planificationCard.refreshTree()
          }
        }

        // (Se quitó de aquí el "3. Procesar cierre de sesión y recálculo de progreso" que
        // llamaba a academicService.processSessionClosure(sesionId): ese motor lee de
        // indicator_attempts, tabla que ningún flujo alcanzable desde esta vista escribe.
        // Siempre devolvía 0 logros — aparentaba funcionar pero era código muerto. El
        // registro real de avance por indicador vive en evaluacion_indicador, vía el
        // Mapa de Rutas (teacherRouteMapPanel.js / IndicadorGradingModal.js).)

        setSaveIcon('check-lg', 'Sesión guardada')
        btn.style.background = 'var(--apple-success)'

        // Mostrar los botones de reporte una vez guardado
        const rBtn = actionsContainer?.querySelector('#btn-reporte-dia')
        if (rBtn) rBtn.style.display = ''
        const mBtn = actionsContainer?.querySelector('#btn-resumen-mes')
        if (mBtn) mBtn.style.display = ''

        // Announce save success
        const presentes = Object.values(estado).filter((v) => v === 'P').length
        const ausentes = Object.values(estado).filter((v) => v === 'A').length
        announce(`Sesión guardada exitosamente. ${presentes} presentes, ${ausentes} ausentes.`)

        // 5. Mostrar pantalla de éxito (overlay sólido sobre todo el contenido)
        const overlay = document.createElement('div')
        overlay.className = 'pm-saved-overlay'
        overlay.classList.add('pm-saved-overlay')

        overlay.innerHTML = `
  <section
    class="pm-saved-dialog"
    role="dialog"
    aria-modal="true"
    aria-labelledby="pm-saved-title"
    aria-describedby="pm-saved-description"
  >
    <header class="pm-saved-header">
      <div class="pm-saved-status-icon" aria-hidden="true">
        <i class="bi bi-check-lg"></i>
      </div>

      <div class="pm-saved-header-copy">
        <span class="pm-saved-eyebrow">Proceso completado</span>
        <h2 id="pm-saved-title">Sesión guardada</h2>
        <p id="pm-saved-description">
          Selecciona qué deseas hacer a continuación.
        </p>
      </div>
    </header>

    <div class="pm-saved-content">
      <section class="pm-action-section" aria-labelledby="pm-main-actions-title">
        <div class="pm-section-heading">
          <i class="bi bi-lightning-charge"></i>
          <h3 id="pm-main-actions-title">Acciones principales</h3>
        </div>

        <div class="pm-actions-grid pm-actions-grid-featured">
          <button
            type="button"
            class="pm-action-card pm-action-card-primary"
            id="btn-resumen-pedagogico"
          >
            <span class="pm-action-icon" aria-hidden="true">
              <i class="bi bi-bar-chart-steps"></i>
            </span>

            <span class="pm-action-content">
              <strong>Resumen pedagógico</strong>
              <small>Revisa avances y resultados de la sesión.</small>
            </span>

            <i class="bi bi-chevron-right pm-action-arrow" aria-hidden="true"></i>
          </button>

          <button
            type="button"
            class="pm-action-card"
            id="btn-editar-asistencia"
          >
            <span class="pm-action-icon" aria-hidden="true">
              <i class="bi bi-person-check"></i>
            </span>

            <span class="pm-action-content">
              <strong>Editar asistencia</strong>
              <small>Corrige la asistencia registrada.</small>
            </span>

            <i class="bi bi-chevron-right pm-action-arrow" aria-hidden="true"></i>
          </button>
        </div>
      </section>

      <section class="pm-action-section" aria-labelledby="pm-reports-title">
        <div class="pm-section-heading">
          <i class="bi bi-file-earmark-text"></i>
          <h3 id="pm-reports-title">Informes y reportes</h3>
        </div>

        <div class="pm-actions-grid">
          <button
            type="button"
            class="pm-action-card"
            id="btn-reporte-dia-overlay"
          >
            <span class="pm-action-icon" aria-hidden="true">
              <i class="bi bi-file-earmark-text"></i>
            </span>

            <span class="pm-action-content">
              <strong>Reporte del día</strong>
              <small>Visualiza el reporte diario en HTML con opción a PDF.</small>
            </span>

            <span class="pm-action-badge">HTML / PDF</span>
          </button>

          <button
            type="button"
            class="pm-action-card"
            id="btn-resumen-mes-overlay"
          >
            <span class="pm-action-icon" aria-hidden="true">
              <i class="bi bi-calendar2-range"></i>
            </span>

            <span class="pm-action-content">
              <strong>Resumen del mes</strong>
              <small>Consulta la evolución mensual en HTML o descarga en PDF.</small>
            </span>

            <span class="pm-action-badge">HTML / PDF</span>
          </button>

          <button
            type="button"
            class="pm-action-card"
            id="btn-informe-ped-overlay"
          >
            <span class="pm-action-icon" aria-hidden="true">
              <i class="bi bi-mortarboard"></i>
            </span>

            <span class="pm-action-content">
              <strong>Informe pedagógico</strong>
              <small>Visualiza el informe académico en HTML con exportación a PDF.</small>
            </span>

            <span class="pm-action-badge">HTML / PDF</span>
          </button>
        </div>
      </section>

      <section class="pm-action-section" aria-labelledby="pm-share-title">
        <div class="pm-section-heading">
          <i class="bi bi-share"></i>
          <h3 id="pm-share-title">Compartir</h3>
        </div>

        <div class="pm-actions-grid pm-actions-grid-share">
          <button
            type="button"
            class="pm-action-card"
            id="btn-compartir-correo"
          >
            <span class="pm-action-icon" aria-hidden="true">
              <i class="bi bi-envelope"></i>
            </span>

            <span class="pm-action-content">
              <strong>Enviar por correo</strong>
              <small>Comparte los resultados por email.</small>
            </span>

            <i class="bi bi-chevron-right pm-action-arrow" aria-hidden="true"></i>
          </button>

          <button
            type="button"
            class="pm-action-card pm-action-card-whatsapp"
            id="btn-compartir-whatsapp"
          >
            <span class="pm-action-icon" aria-hidden="true">
              <i class="bi bi-whatsapp"></i>
            </span>

            <span class="pm-action-content">
              <strong>Enviar por WhatsApp</strong>
              <small>Comparte rápidamente el reporte.</small>
            </span>

            <i class="bi bi-chevron-right pm-action-arrow" aria-hidden="true"></i>
          </button>
        </div>
      </section>
    </div>

    <footer class="pm-saved-footer">
      <button
        type="button"
        class="pm-nav-button"
        id="btn-volver-hoy"
      >
        <i class="bi bi-arrow-left"></i>
        <span>Volver a hoy</span>
      </button>

      <button
        type="button"
        class="pm-nav-button pm-nav-button-primary"
        id="btn-ir-calendario"
      >
        <i class="bi bi-calendar3"></i>
        <span>Ir al calendario</span>
      </button>
    </footer>
  </section>
`
        document.body.appendChild(overlay)

        // Attach event listeners
        const resumenPedBtn = overlay.querySelector('#btn-resumen-pedagogico')
        const editarBtn = overlay.querySelector('#btn-editar-asistencia')
        const correoBtn = overlay.querySelector('#btn-compartir-correo')
        const whatsBtn = overlay.querySelector('#btn-compartir-whatsapp')
        const volverHoyBtn = overlay.querySelector('#btn-volver-hoy')
        const calBtn = overlay.querySelector('#btn-ir-calendario')

        if (_summaryPanel) _summaryPanel.destroy()
        _summaryPanel = createSessionSummaryPanel()
        const summaryPanel = _summaryPanel
        if (resumenPedBtn) {
          resumenPedBtn.onclick = () => {
            summaryPanel.open({
              sesionId,
              claseNombre: clase?.nombre || 'Clase',
              fecha: fechaHoy,
              supabase,
            })
          }
        }

        if (editarBtn)
          editarBtn.onclick = () => {
            overlay.remove()
            setSaveIcon('floppy', 'Guardar sesión')
            btn.style.background = ''
            btn.disabled = false
            btn.style.display = ''
          }

        if (correoBtn)
          correoBtn.onclick = async () => {
            const asistenciaData = alumnos
              .filter((a) => estado[a.id])
              .map((a) => ({
                alumno_id: a.id,
                estado: estado[a.id],
              }))
            const subject = encodeURIComponent(
              `Reporte de Clase - ${clase?.nombre || ''} - ${fechaHoy}`,
            )
            const bodyText = generarReporteTexto(asistenciaData, dslContent, alumnos, clase, fechaHoy)
            abrirEnlaceConLimite(`mailto:?subject=${subject}&body=`, bodyText, 1800)
          }

        if (whatsBtn)
          whatsBtn.onclick = async () => {
            const asistenciaData = alumnos
              .filter((a) => estado[a.id])
              .map((a) => ({
                alumno_id: a.id,
                estado: estado[a.id],
              }))
            const bodyText = generarReporteTexto(asistenciaData, dslContent, alumnos, clase, fechaHoy)
            abrirEnlaceConLimite('https://wa.me/?text=', bodyText, 1600)
          }

        if (volverHoyBtn)
          volverHoyBtn.onclick = () => {
            overlay.remove()
            navigateTo('hoy')
          }

        if (calBtn)
          calBtn.onclick = () => {
            overlay.remove()
            navigateTo('fechas')
          }

        const reporteDiaBtn = overlay.querySelector('#btn-reporte-dia-overlay')
        if (reporteDiaBtn) {
          reporteDiaBtn.onclick = async () => {
            const originalHtml = reporteDiaBtn.innerHTML
            reporteDiaBtn.disabled = true
            reporteDiaBtn.innerHTML = '<i class="bi bi-hourglass-split"></i> Generando…'
            try {
              await generateDailyReport(sesionId)
            } finally {
              reporteDiaBtn.disabled = false
              reporteDiaBtn.innerHTML = originalHtml
            }
          }
        }

        // Handler para descartar borrador
        const btnDescartarBorrador = container.querySelector('#btn-descartar-borrador')
        if (btnDescartarBorrador) {
          btnDescartarBorrador.addEventListener('click', async () => {
            if (confirm('¿Desea descartar este borrador? La fecha se limpiará por completo.')) {
              try {
                btnDescartarBorrador.disabled = true
                btnDescartarBorrador.innerHTML = '<span class="spinner-border spinner-border-sm" role="status"></span> Descartando...'
                if (sesionExistenteData?.id) {
                  await eliminarSesion(sesionExistenteData.id)
                }
                AppToast.show('Borrador descartado correctamente', 'success')
                invalidateClasesCache()
                invalidateCalendarioViews()
                window.location.hash = '#/fechas'
              } catch (err) {
                AppToast.show('Error al descartar: ' + err.message, 'danger')
                btnDescartarBorrador.disabled = false
                btnDescartarBorrador.innerHTML = '<i class="bi bi-trash"></i> Descartar'
              }
            }
          })
        }

        const resumenMesBtn = overlay.querySelector('#btn-resumen-mes-overlay')
        if (resumenMesBtn) {
          // Los reportes mensuales requieren un claseId — no aplican para sesiones emergentes
          if (!claseId) {
            resumenMesBtn.disabled = true
            resumenMesBtn.title = 'No disponible para actividades especiales'
            resumenMesBtn.style.opacity = '0.5'
          } else {
            resumenMesBtn.onclick = async () => {
              const originalHtml = resumenMesBtn.innerHTML
              resumenMesBtn.disabled = true
              resumenMesBtn.innerHTML = '<i class="bi bi-hourglass-split"></i> Generando…'
              try {
                const now = new Date()
                await generateMonthlyAttendance(claseId, now.getFullYear(), now.getMonth() + 1)
              } finally {
                resumenMesBtn.disabled = false
                resumenMesBtn.innerHTML = originalHtml
              }
            }
          }
        }

        const informePedBtn = overlay.querySelector('#btn-informe-ped-overlay')
        if (informePedBtn) {
          // Los informes pedagógicos requieren un claseId — no aplican para sesiones emergentes
          if (!claseId) {
            informePedBtn.disabled = true
            informePedBtn.title = 'No disponible para actividades especiales'
            informePedBtn.style.opacity = '0.5'
          } else {
            informePedBtn.onclick = async () => {
              const originalHtml = informePedBtn.innerHTML
              informePedBtn.disabled = true
              informePedBtn.innerHTML = '<i class="bi bi-hourglass-split"></i> Generando…'
              try {
                const now = new Date()
                const { generateMonthlyPedagogical } = await import('../services/reportService.js');
                await generateMonthlyPedagogical(claseId, now.getFullYear(), now.getMonth() + 1)
              } finally {
                informePedBtn.disabled = false
                informePedBtn.innerHTML = originalHtml
              }
            }
          }
        }
      } catch (err) {
        console.error('Error al guardar sesión:', err)
        setSaveIcon('exclamation-triangle', err.message || 'Error al guardar')
        announce(err.message || 'Error al guardar')
        btn.style.background = 'var(--pm-danger)'
        btn.disabled = false
        setTimeout(() => {
          if (btn.disabled) return
          setSaveIcon('floppy', 'Guardar sesión')
          btn.style.background = ''
        }, 3000)
      }
    }) // end _saveMutex.run
  }

  // === Bulk Actions Logic ===
  const alumnosRegistrables = alumnos.filter((a) => !exentosInstitucionales.has(a.id))
  const _bulkActions = createBulkActions(container, {
    onMarkAll: async (tipo) => {
      const justificados = alumnosRegistrables.filter((a) => estado[a.id] === 'J' || Boolean(justificaciones[a.id]))
      if (justificados.length > 0) {
        const confirmar = window.confirm(
          `Hay ${justificados.length} alumno(s) con justificación registrada. ` +
          `¿Desea cambiar a todos a ${tipo === 'P' ? 'presentes' : 'ausentes'} y eliminar sus justificaciones? ` +
          `\n\nPresione Aceptar para sobrescribir y eliminar las justificaciones, o Cancelar para mantenerlos justificados.`
        )
        if (!confirmar) {
          // Si cancela, marcar solo los no justificados
          alumnosRegistrables.forEach((a) => {
            if (estado[a.id] !== 'J' && !justificaciones[a.id]) {
              estado[a.id] = tipo
            }
          })
          studentList.render()
          _updateProgress()
          try { await _autoSave(true) } catch (_e) { console.warn(`[asistencia] autoSave error on bulk ${tipo}:`, _e) }
          announce(`Alumnos no justificados marcados como ${tipo === 'P' ? 'presentes' : 'ausentes'}. Se preservaron los justificados.`)
          return
        }

        // Si confirma, borrar las justificaciones en Storage y DB
        for (const a of justificados) {
          const j = justificaciones[a.id]
          const existingUrl = j?.evidencia_url || j?.evidencia_base64
          if (existingUrl) deleteEvidencia(existingUrl).catch?.(() => {})
          if (j?.id) eliminarJustificacion(j.id).catch?.(console.warn)
          else if (sesionId) {
            eliminarJustificacionRegistro({ sesionId, alumnoId: a.id }).catch?.(() => {})
          }
          delete justificaciones[a.id]
        }
      }

      alumnosRegistrables.forEach((a) => { estado[a.id] = tipo })
      studentList.render()
      _updateProgress()
      try { await _autoSave(true) } catch (_e) { console.warn(`[asistencia] autoSave error on bulk ${tipo}:`, _e) }
      announce(`Todos los ${alumnosRegistrables.length} alumnos marcados como ${tipo === 'P' ? 'presentes' : 'ausentes'}.`)
    },
    onClearAll: async () => {
      const justificados = alumnosRegistrables.filter((a) => estado[a.id] === 'J' || Boolean(justificaciones[a.id]))
      if (justificados.length > 0) {
        const confirmar = window.confirm(
          `Hay ${justificados.length} alumno(s) con justificación registrada. ` +
          `¿Desea desmarcar a todos incluyendo a los justificados? Se eliminarán sus justificaciones.`
        )
        if (!confirmar) {
          // Si cancela, desmarcar solo los no justificados
          alumnosRegistrables.forEach((a) => {
            if (estado[a.id] !== 'J' && !justificaciones[a.id]) {
              estado[a.id] = null
            }
          })
          studentList.render()
          _updateProgress()
          try { await _autoSave(true) } catch (_e) { console.warn(`[asistencia] autoSave error on clear all:`, _e) }
          announce(`Se desmarcaron los alumnos no justificados.`)
          return
        }

        for (const a of justificados) {
          const j = justificaciones[a.id]
          const existingUrl = j?.evidencia_url || j?.evidencia_base64
          if (existingUrl) deleteEvidencia(existingUrl).catch?.(() => {})
          if (j?.id) eliminarJustificacion(j.id).catch?.(console.warn)
          else if (sesionId) {
            eliminarJustificacionRegistro({ sesionId, alumnoId: a.id }).catch?.(() => {})
          }
          delete justificaciones[a.id]
        }
      }

      alumnosRegistrables.forEach((a) => { estado[a.id] = null })
      studentList.render()
      _updateProgress()
      try { await _autoSave(true) } catch (_e) { console.warn(`[asistencia] autoSave error on clear all:`, _e) }
      announce(`Se desmarcaron las asistencias de todos los alumnos.`)
    },
  })
  _cleanups.push(() => _bulkActions.destroy())
  studentList.render()
  _updateProgress()

  // === TOUR INTERACTIVO (delegado a AsistenciaTour) ===
  const tour = new AsistenciaTour(container)
  tour.mount()

  // Conectar botón de ayuda al tour
  const helpBtn = container.querySelector('#pm-btn-help')
  if (helpBtn) helpBtn.onclick = () => tour.start()

  // RETORNAR CLEANUP PARA EL ROUTER
  return () => {
    console.log('[AsistenciaView] Cleanup ejecutado por el Router')
    tour.destroy()
    try {
      _justifModal.close()
    } catch (_) { }

    // Remover overlay de "Sesión Guardada" si quedó en el DOM
    document.querySelectorAll('.pm-saved-overlay').forEach((el) => el.remove())

    _cleanups.forEach((fn) => {
      try {
        fn()
      } catch (_) { }
    })
  }
}
