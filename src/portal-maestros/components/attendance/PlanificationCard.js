import { escHTML } from '../../utils/portalUtils.js'
import * as weeklyPlanAdapter from '../../../modules/planificacion/api/weeklyPlanAdapter.js'
import { renderMapaContenidoSVG } from '../../../modules/planificacion/components/MapaContenidoSVG.js'
import { config } from '../../../core/config/config.js'
import { AppToast } from '../../../shared/components/AppToast.js'
import { abrirMapaDeRutas } from '../teacherRouteMapPanel.js'
import { supabase } from '../../../lib/supabaseClient.js'

const STATUS_META = {
  pending: { label: 'Pendiente', icon: '⚪', className: 'pending' },
  viewed: { label: 'Vista', icon: '🟡', className: 'viewed' },
  graded: { label: 'Calificada', icon: '🟢', className: 'graded' },
  current: { label: 'En curso', icon: '🔵', className: 'current' },
}

function normalizeNullableId(value) {
  if (value == null) return null
  const text = String(value).trim()
  if (!text || text.toLowerCase() === 'null' || text.toLowerCase() === 'undefined') return null
  return text
}

export function createPlanificationCard(container, opts) {
  const claseId = normalizeNullableId(opts.claseId)
  let activeRoute = null
  let weeklyPlan = null
  let progressMap = {}
  let teacherAdjustmentsMap = {}
  let teacherActiveIndicador = null
  const cleanups = []

  const planificacionCard = container.querySelector('#pm-planificacion-card')
  const planDropdown = container.querySelector('#pm-planificacion-dropdown')
  const planNombreEl = container.querySelector('#pm-planificacion-nombre')
  const planHeader = container.querySelector('#pm-planificacion-header')
  const treeContainer = container.querySelector('#pm-route-tree-container')

  if (planHeader) {
    if (planificacionCard && planDropdown) {
      planificacionCard.classList.remove('open')
      planDropdown.style.display = 'none'
    }
    planHeader.setAttribute('role', 'button')
    planHeader.setAttribute('tabindex', '0')
    planHeader.setAttribute('aria-controls', 'pm-planificacion-dropdown')
    planHeader.setAttribute('aria-expanded', 'false')
    planHeader.onclick = (event) => {
      if (event.target.closest('button')) return
      const isOpen = planificacionCard.classList.toggle('open')
      planDropdown.style.display = isOpen ? 'block' : 'none'
      planHeader.setAttribute('aria-expanded', String(isOpen))
    }
    planHeader.onkeydown = (event) => {
      if (event.target !== planHeader || !['Enter', ' '].includes(event.key)) return
      event.preventDefault()
      planHeader.click()
    }
    cleanups.push(() => { planHeader.onclick = null; planHeader.onkeydown = null })
  }

  const tabsEl = container.querySelector('.pm-planificacion-tabs-pill')
  if (tabsEl) tabsEl.style.display = 'none'
  const listRutasEl = container.querySelector('#pm-plan-list-rutas')
  if (listRutasEl) listRutasEl.style.display = 'none'
  const listPlanesEl = container.querySelector('#pm-plan-list-planificaciones')
  if (listPlanesEl) listPlanesEl.style.display = 'none'
  const proposalTrigger = container.querySelector('#pm-curriculo-proposal-trigger')
  if (proposalTrigger) proposalTrigger.style.display = 'none'

  if (!document.getElementById('pm-weekly-card-styles')) {
    const style = document.createElement('style')
    style.id = 'pm-weekly-card-styles'
    style.textContent = `
      .pm-weekly-nav {
        display:flex; align-items:center; justify-content:space-between;
        background:rgba(0,0,0,0.2); padding:8px 12px; border-radius:10px; margin-bottom:12px;
      }
      .pm-weekly-nav-btn {
        background:var(--pm-primary, #3b82f6); border:none; color:#fff;
        padding:4px 10px; border-radius:6px; font-weight:700; font-size:0.75rem; cursor:pointer;
      }
      .pm-weekly-nav-btn:disabled { background:rgba(255,255,255,0.05); color:rgba(255,255,255,0.25); cursor:not-allowed; }
      .pm-weekly-title { font-size:0.8rem; font-weight:800; text-transform:uppercase; color:rgba(255,255,255,0.5); }
      .pm-weekly-box {
        background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05);
        border-radius:12px; padding:12px; margin-bottom:10px;
      }
      .pm-weekly-label { font-size:0.7rem; font-weight:800; text-transform:uppercase; color:var(--pm-primary); margin-bottom:4px; }
      .pm-weekly-text { font-size:0.85rem; color:#fff; font-weight:600; line-height:1.3; }
      .pm-weekly-desc { font-size:0.8rem; color:var(--pm-text-muted, #9ca3af); line-height:1.35; margin-top:4px; }
      .pm-weekly-indicator-badge {
        display:inline-flex; align-items:center; gap:6px; background:rgba(59,130,246,0.15); color:#60a5fa;
        border:1px solid rgba(59,130,246,0.3); padding:6px 12px; border-radius:20px; font-size:0.78rem; font-weight:700; cursor:pointer;
      }
      .pm-weekly-sequence { display:grid; gap:8px; margin-top:12px; }
      .pm-weekly-sequence-item {
        display:flex; align-items:flex-start; justify-content:space-between; gap:10px;
        border:1px solid rgba(255,255,255,0.06); border-radius:10px; padding:10px 12px; background:rgba(255,255,255,0.02);
      }
      .pm-weekly-sequence-item.current { border-color:rgba(59,130,246,0.35); background:rgba(59,130,246,0.08); }
      .pm-weekly-sequence-item.graded { border-color:rgba(74,222,128,0.25); }
      .pm-weekly-sequence-item.viewed { border-color:rgba(251,191,36,0.25); }
      .pm-weekly-sequence-status { font-size:0.76rem; font-weight:800; border-radius:999px; padding:4px 10px; white-space:nowrap; background:rgba(255,255,255,0.06); }
      .pm-weekly-sequence-title { font-size:0.83rem; font-weight:700; color:#fff; }
      .pm-weekly-sequence-meta { font-size:0.75rem; color:var(--pm-text-muted, #9ca3af); margin-top:3px; }
      .pm-weekly-edit-btn {
        width:100%; margin-top:8px; border:none; border-radius:10px; padding:10px 12px;
        background:rgba(59,130,246,0.16); color:#93c5fd; font-weight:700; cursor:pointer;
      }
      .pm-weekly-edit-btn:hover { background:rgba(59,130,246,0.22); }
      .pm-weekly-chip {
        display:inline-flex; align-items:center; gap:6px; padding:4px 10px; border-radius:999px;
        background:rgba(16,185,129,0.12); color:#6ee7b7; font-size:0.74rem; font-weight:700; margin-top:8px;
      }
    `
    document.head.appendChild(style)
  }

  function getSessionState() {
    return typeof opts.getSessionState === 'function'
      ? opts.getSessionState()
      : { isRegistered: false }
  }

  async function loadTeacherAdjustmentsMap(weeklyPlanId) {
    if (!weeklyPlanId || !claseId || !opts.maestro?.id) return {}
    const adjustments = await weeklyPlanAdapter
      .obtenerAjustesPlanDocente(claseId, opts.maestro.id, weeklyPlanId)
      .catch(() => [])

    return adjustments.reduce((acc, item) => {
      acc[String(item.week_number)] = item
      return acc
    }, {})
  }

  function resolveDisplayItem(item) {
    const adjustment = teacherAdjustmentsMap[String(item.week_number)] || null
    return {
      ...item,
      teacher_strategy: adjustment?.teacher_strategy || item.teacher_strategy,
      student_activity: adjustment?.student_activity || item.student_activity,
      homework: adjustment?.homework || item.homework,
      evidence: adjustment?.evidence || item.evidence,
      teacher_notes: adjustment?.teacher_notes || '',
      hasTeacherAdjustment: Boolean(adjustment),
    }
  }

  function setPlanState(state, label) {
    if (planificacionCard) planificacionCard.dataset.planState = state
    if (planNombreEl && label) planNombreEl.textContent = label
    if (state !== 'ready') {
      const badge = container.querySelector('#pm-active-tema-badge')
      if (badge) { badge.textContent = ''; badge.style.display = 'none' }
    }
  }

  async function init() {
    try {
      if (!planificacionCard) return
      planificacionCard.style.display = ''
      setPlanState('loading', 'Cargando planificación…')
      teacherActiveIndicador = null
      weeklyPlan = null
      if (treeContainer) treeContainer.textContent = 'Cargando planificación…'
      // Cargar/refrescar datos conserva la apertura elegida por el maestro.
      activeRoute = await weeklyPlanAdapter.obtenerRutaActivaPorGrupo(claseId)

      if (!activeRoute) {
        const hasTeacherRoute = await loadTeacherRouteFallback()
        if (!hasTeacherRoute) {
          setPlanState('empty', 'Sin guía ACM asignada')
          renderNoRouteMap()
        }
        return
      }

      progressMap = await weeklyPlanAdapter.obtenerProgresoGrupo(claseId).catch(() => ({}))
      weeklyPlan =
        (activeRoute.weekly_plan_id && await weeklyPlanAdapter.obtenerPlanSemanalPorId?.(activeRoute.weekly_plan_id)) ||
        await weeklyPlanAdapter.obtenerPlanSemanalPorNivel(activeRoute.level_id, 'violín')
      teacherAdjustmentsMap = await loadTeacherAdjustmentsMap(activeRoute?.weekly_plan_id)

      if (!weeklyPlan) {
        setPlanState('empty', 'Ruta ACM sin plan semanal')
        if (treeContainer) treeContainer.textContent = 'La ruta activa no tiene un plan semanal disponible. Revisa la configuración de la planificación.'
        return
      }
      setPlanState('ready', weeklyPlan.instrument
        ? `${weeklyPlan.instrument} · Ruta Activa ACM`
        : 'Ruta Activa ACM')
      renderWeeklyCard()
    } catch (err) {
      console.error('[PlanificationCard] Error inicializando:', err)
      setPlanState('error', 'No se pudo cargar la planificación')
      if (treeContainer) {
        treeContainer.innerHTML = '<div role="status" style="color:var(--pm-text-muted);font-size:0.85rem;padding:8px;">No se pudo cargar la planificación. <button type="button" class="btn btn-sm btn-outline-primary" data-retry-plan>Reintentar</button></div>'
        treeContainer.querySelector('[data-retry-plan]')?.addEventListener('click', (event) => {
          event.stopPropagation()
          init()
        })
      }
    }
  }

  function resolveWeekStatus(item, currentWeekNum) {
    const hasAnyGrade = Object.keys(progressMap).some((key) => {
      if (!item.indicator_id) return false
      return key.endsWith(`_${item.indicator_id}`) && progressMap[key]?.status && progressMap[key]?.status !== 'not_started'
    })

    if (hasAnyGrade) return STATUS_META.graded
    if (item.week_number < currentWeekNum) return STATUS_META.viewed
    if (item.week_number === currentWeekNum && getSessionState().isRegistered) return STATUS_META.viewed
    if (item.week_number === currentWeekNum) return STATUS_META.current
    return STATUS_META.pending
  }

  function renderWeeklySequence(currentWeekNum) {
    const items = weeklyPlan?.items || []
    return `
      <div class="pm-weekly-box" style="margin-bottom:0;">
        <div class="pm-weekly-label">Secuencia de lo dado y calificado</div>
        <div class="pm-weekly-sequence">
          ${items.map((item) => {
            const resolvedItem = resolveDisplayItem(item)
            const status = resolveWeekStatus(item, currentWeekNum)
            return `
              <div class="pm-weekly-sequence-item ${status.className}">
                <div>
                  <div class="pm-weekly-sequence-title">Semana ${item.week_number} · ${escHTML(item.topic)}</div>
                  <div class="pm-weekly-sequence-meta">${escHTML(resolvedItem.assessment_method || resolvedItem.evidence || 'Sin evidencia registrada')}</div>
                  ${resolvedItem.hasTeacherAdjustment ? '<div class="pm-weekly-chip">✍️ Ajuste docente aplicado</div>' : ''}
                </div>
                <div class="pm-weekly-sequence-status">${status.icon} ${status.label}</div>
              </div>
            `
          }).join('')}
        </div>
      </div>
    `
  }

  function openAdjustmentModal(currentItem) {
    const overlay = document.createElement('div')
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.72);backdrop-filter:blur(4px);z-index:2100;display:flex;align-items:center;justify-content:center;padding:16px;'
    overlay.innerHTML = `
      <div style="width:min(720px,100%);max-height:90vh;overflow:auto;background:var(--pm-surface,#0f172a);color:var(--pm-text,#fff);border:1px solid var(--pm-border,rgba(255,255,255,.1));border-radius:18px;">
        <div style="padding:16px 18px;border-bottom:1px solid rgba(255,255,255,.08);display:flex;justify-content:space-between;gap:12px;align-items:start;">
          <div>
            <div style="font-weight:800;font-size:1rem;">Ajuste docente controlado</div>
            <div style="font-size:.85rem;color:var(--pm-text-muted,#94a3b8);margin-top:4px;">Semana ${currentItem.week_number}. Esto NO reemplaza la guía ACM; solo guarda la adaptación del maestro para esta clase.</div>
          </div>
          <button type="button" data-close-modal style="border:none;background:none;color:inherit;font-size:1.4rem;cursor:pointer;">×</button>
        </div>
        <form id="pm-weekly-adjustment-form" style="padding:16px 18px;display:grid;gap:14px;">
          <label style="display:grid;gap:6px;font-size:.85rem;font-weight:700;">Estrategia docente ajustada
            <textarea name="teacher_strategy" rows="3" style="width:100%;border-radius:12px;padding:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);color:inherit;">${escHTML(currentItem.teacher_strategy || '')}</textarea>
          </label>
          <label style="display:grid;gap:6px;font-size:.85rem;font-weight:700;">Actividad del estudiante
            <textarea name="student_activity" rows="3" style="width:100%;border-radius:12px;padding:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);color:inherit;">${escHTML(currentItem.student_activity || '')}</textarea>
          </label>
          <label style="display:grid;gap:6px;font-size:.85rem;font-weight:700;">Tarea
            <textarea name="homework" rows="2" style="width:100%;border-radius:12px;padding:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);color:inherit;">${escHTML(currentItem.homework || '')}</textarea>
          </label>
          <label style="display:grid;gap:6px;font-size:.85rem;font-weight:700;">Evidencia esperada ajustada
            <textarea name="evidence" rows="2" style="width:100%;border-radius:12px;padding:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);color:inherit;">${escHTML(currentItem.evidence || '')}</textarea>
          </label>
          <label style="display:grid;gap:6px;font-size:.85rem;font-weight:700;">Notas pedagógicas del maestro
            <textarea name="teacher_notes" rows="3" style="width:100%;border-radius:12px;padding:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);color:inherit;">${escHTML(currentItem.teacher_notes || '')}</textarea>
          </label>
          <div style="display:flex;justify-content:flex-end;gap:10px;">
            <button type="button" data-close-modal style="border:1px solid rgba(255,255,255,.12);background:transparent;color:inherit;padding:10px 14px;border-radius:12px;font-weight:700;cursor:pointer;">Cancelar</button>
            <button type="submit" style="border:none;background:var(--pm-primary,#2563eb);color:#fff;padding:10px 14px;border-radius:12px;font-weight:700;cursor:pointer;">Guardar ajuste</button>
          </div>
        </form>
      </div>
    `

    const close = () => overlay.remove()
    overlay.querySelectorAll('[data-close-modal]').forEach((btn) => { btn.onclick = close })
    overlay.onclick = (event) => { if (event.target === overlay) close() }

    const form = overlay.querySelector('#pm-weekly-adjustment-form')
    form.onsubmit = async (event) => {
      event.preventDefault()
      const fd = new FormData(form)
      try {
        await weeklyPlanAdapter.guardarAjustePlanDocente({
          group_id: claseId,
          teacher_id: opts.maestro?.id,
          weekly_plan_id: activeRoute?.weekly_plan_id,
          week_number: currentItem.week_number,
          teacher_strategy: String(fd.get('teacher_strategy') || '').trim(),
          student_activity: String(fd.get('student_activity') || '').trim(),
          homework: String(fd.get('homework') || '').trim(),
          evidence: String(fd.get('evidence') || '').trim(),
          teacher_notes: String(fd.get('teacher_notes') || '').trim(),
        })
        AppToast.success('Ajuste docente guardado sin modificar la guía ACM.')
        close()
        await init()
      } catch (err) {
        console.error('[PlanificationCard] Error guardando ajuste docente:', err)
        AppToast.error(err.message || 'No se pudo guardar el ajuste docente.')
      }
    }

    document.body.appendChild(overlay)
  }

  function renderWeeklyCard() {
    if (!treeContainer || !weeklyPlan) return

    const currentWeekNum = activeRoute.current_week || 1
    const baseItem = (weeklyPlan.items || []).find((item) => item.week_number === currentWeekNum)
    const currentItem = baseItem ? resolveDisplayItem(baseItem) : null

    if (!currentItem) {
      treeContainer.innerHTML = `<div style="padding:10px;font-size:0.8rem;color:var(--pm-text-muted);">No hay planificación registrada para la Semana ${currentWeekNum}</div>`
      return
    }

    const activeBadge = container.querySelector('#pm-active-tema-badge')
    if (activeBadge) {
      activeBadge.textContent = `Semana ${currentWeekNum}: ${currentItem.topic}`
      activeBadge.style.display = 'inline-block'
    }

    treeContainer.innerHTML = `
      <div class="pm-weekly-nav">
        <button class="pm-weekly-nav-btn prev" ${currentWeekNum <= 1 ? 'disabled' : ''}>◀ Anterior</button>
        <span class="pm-weekly-title">Semana ${currentWeekNum} de ${weeklyPlan.items.length}</span>
        <button class="pm-weekly-nav-btn next" ${currentWeekNum >= weeklyPlan.items.length ? 'disabled' : ''}>Siguiente ▶</button>
      </div>

      <div class="pm-weekly-box">
        <div class="pm-weekly-label">Tema de la Clase</div>
        <div class="pm-weekly-text">${escHTML(currentItem.topic)}</div>
      </div>

      <div class="pm-weekly-box">
        <div class="pm-weekly-label">Objetivo Pedagógico</div>
        <div class="pm-weekly-desc">${escHTML(currentItem.objective)}</div>
      </div>

      <div class="pm-weekly-box">
        <div class="pm-weekly-label">Estrategia Metodológica / Actividades</div>
        <div class="pm-weekly-desc">${escHTML(currentItem.teacher_strategy || 'Sin estrategia registrada')}</div>
      </div>

      <div class="pm-weekly-box">
        <div class="pm-weekly-label">Evidencia Requerida</div>
        <div class="pm-weekly-desc">📸 ${escHTML(currentItem.evidence || 'Sin evidencia registrada')}</div>
      </div>

      <div class="pm-weekly-box">
        <div class="pm-weekly-label">Actividad del Estudiante / Tarea</div>
        <div class="pm-weekly-desc">${escHTML(currentItem.student_activity || 'Sin actividad registrada')}</div>
        <div class="pm-weekly-desc" style="margin-top:8px;"><strong>Tarea:</strong> ${escHTML(currentItem.homework || 'Sin tarea registrada')}</div>
        ${currentItem.teacher_notes ? `<div class="pm-weekly-desc" style="margin-top:8px;"><strong>Nota docente:</strong> ${escHTML(currentItem.teacher_notes)}</div>` : ''}
        ${currentItem.hasTeacherAdjustment ? '<div class="pm-weekly-chip">✍️ Ajuste docente aplicado sobre la guía ACM</div>' : ''}
        <button type="button" class="pm-weekly-edit-btn" id="btn-edit-weekly-adjustment">Editar ajuste docente</button>
      </div>

      <div class="pm-weekly-box">
        <div class="pm-weekly-label">Indicador a Evaluar</div>
        <div class="pm-weekly-indicator-badge" id="btn-eval-indicator-weekly">
          🎯 ${escHTML((currentItem.topic || '').split(' ')[0] || 'Indicador')} — Evaluar
        </div>
      </div>

      ${renderWeeklySequence(currentWeekNum)}
    `

    treeContainer.querySelector('.pm-weekly-nav-btn.prev').onclick = async (e) => {
      e.stopPropagation()
      if (currentWeekNum > 1) {
        activeRoute = await weeklyPlanAdapter.actualizarSemanaRutaActiva(activeRoute.id, currentWeekNum - 1)
        await init()
      }
    }

    treeContainer.querySelector('.pm-weekly-nav-btn.next').onclick = async (e) => {
      e.stopPropagation()
      if (currentWeekNum < weeklyPlan.items.length) {
        activeRoute = await weeklyPlanAdapter.actualizarSemanaRutaActiva(activeRoute.id, currentWeekNum + 1)
        await init()
      }
    }

    const evalBadge = treeContainer.querySelector('#btn-eval-indicator-weekly')
    if (evalBadge) {
      evalBadge.onclick = (e) => {
        e.stopPropagation()
        opts.onIndicadorSelect?.({
          id: currentItem.indicator_id,
          nombre: currentItem.topic,
          node_id: currentItem.node_id,
        })
      }
    }

    const editBtn = treeContainer.querySelector('#btn-edit-weekly-adjustment')
    if (editBtn) {
      editBtn.onclick = (e) => {
        e.stopPropagation()
        openAdjustmentModal(currentItem)
      }
    }

    renderRouteMap(currentWeekNum)
  }

  function renderRouteMap(currentWeekNum) {
    if (!treeContainer || !weeklyPlan || !Array.isArray(weeklyPlan.items) || weeklyPlan.items.length === 0) return

    // Un nodo por semana de la guía activa de la clase. El id es único por
    // semana: varios items comparten node_id (ptema_005 repite), por lo que
    // usar node_id como id rompería el lookup del click (primera coincidencia).
    const nodos = weeklyPlan.items.map((item) => {
      const status = resolveWeekStatus(item, currentWeekNum)
      const estado =
        status === STATUS_META.graded ? 'logrado'
        : status === STATUS_META.pending ? 'pendiente'
        : 'en_proceso'
      return {
        id: `week-${item.week_number}`,
        titulo: `Semana ${item.week_number}: ${item.topic}`,
        estado,
        item,
      }
    })

    const mapaEl = document.createElement('div')
    mapaEl.id = 'pm-ruta-mapa-canvas'
    mapaEl.style.marginTop = '12px'
    treeContainer.appendChild(mapaEl)

    renderMapaContenidoSVG({
      container: mapaEl,
      nodos,
      onNodeClick: async (nodo) => {
        if (!nodo?.item) return
        const targetWeek = Number(nodo.item.week_number)
        if (Number.isFinite(targetWeek) && targetWeek !== currentWeekNum) {
          try {
            activeRoute = await weeklyPlanAdapter.actualizarSemanaRutaActiva(activeRoute.id, targetWeek)
            await init()
          } catch (err) {
            console.error('[PlanificationCard] Error cambiando semana desde el mapa de ruta:', err)
          }
        }
        opts.onIndicadorSelect?.({
          id: nodo.item.indicator_id,
          nombre: nodo.item.topic,
          node_id: nodo.item.node_id,
        })
      },
    })
  }

  // Antes, sin guía ACM, esta card caía a un mini-CRUD propio sobre la tabla
  // `planificaciones` (objetivosEstructurados) — un cuarto sistema de registro
  // de contenido, aislado de maestro_routes. Auditoría: 0 de 3 filas reales en
  // esa tabla tenían objetivos estructurados; nadie lo estaba usando. Se
  async function loadTeacherRouteFallback() {
    if (!claseId) return false
    try {
      const { data: route } = await supabase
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

      if (!route) return false

      const indList = []
      ;(route.unidades || []).forEach((u) => {
        ;(u.objetivos || []).forEach((o) => {
          ;(o.indicadores || []).forEach((ind) => {
            indList.push({
              ...ind,
              topic: ind.nombre,
              breadcrumb: `${u.nombre} › ${o.nombre}`,
            })
          })
        })
      })

      if (indList.length === 0) return false

      setPlanState('ready', `${route.nombre || 'Malla de Clase'} (Malla Docente)`)

      await renderTeacherRouteCard(route, indList)
      return true
    } catch (e) {
      console.warn('[PlanificationCard] Error checking teacher route fallback:', e)
      return false
    }
  }

  async function renderTeacherRouteCard(route, indList) {
    if (!treeContainer) return

    let evaluations = []
    try {
      const { data } = await supabase
        .from('evaluacion_indicador')
        .select('maestro_indicador_id, alumno_id, nota, recovery_status, recovery_notes')
        .eq('clase_id', claseId)
      evaluations = data || []
    } catch (_e) {}

    const evalMap = {}
    evaluations.forEach((ev) => {
      if (!evalMap[ev.maestro_indicador_id]) evalMap[ev.maestro_indicador_id] = []
      evalMap[ev.maestro_indicador_id].push(ev)
    })

    const storageKey = `pm_active_ind_${claseId}`
    let currentIndId = null
    try { currentIndId = localStorage.getItem(storageKey) } catch (_) {}

    // Encontrar posición actual en la planificación: guardado en storage o primer indicador no completado
    let activeInd = indList.find((i) => i.id === currentIndId)
    if (!activeInd) {
      activeInd = indList.find((ind) => {
        const evs = evalMap[ind.id] || []
        const totalAlumnos = opts.alumnos?.length || 1
        const aprobados = evs.filter((e) => (e.nota >= 3) || e.recovery_status === 'recuperado').length
        return aprobados < totalAlumnos
      }) || indList[0]
    }

    teacherActiveIndicador = { id: activeInd.id, nombre: activeInd.nombre }

    const activeBadge = container.querySelector('#pm-active-tema-badge')
    if (activeBadge) {
      activeBadge.textContent = `🎯 ${activeInd.nombre}`
      activeBadge.style.display = 'inline-block'
    }

    treeContainer.innerHTML = `
      <!-- Banner de Posición Actual en la Planificación -->
      <div class="pm-current-position-banner" style="
        background: linear-gradient(135deg, rgba(79, 70, 229, 0.14) 0%, rgba(59, 130, 246, 0.08) 100%);
        border: 1px solid rgba(79, 70, 229, 0.35);
        border-radius: 14px;
        padding: 1rem 1.15rem;
        margin-bottom: 1.25rem;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
      ">
        <div style="flex: 1; min-width: 240px;">
          <div style="display: flex; align-items: center; gap: 8px; font-size: 0.72rem; font-weight: 800; color: #818cf8; text-transform: uppercase; letter-spacing: 0.5px;">
            <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #6366f1; box-shadow: 0 0 8px #6366f1;"></span>
            Posición Actual en la Planificación
          </div>
          <div style="font-size: 1.05rem; font-weight: 800; color: var(--pm-text, #fff); margin-top: 4px;">
            🎯 ${escHTML(activeInd.nombre)}
          </div>
          ${activeInd.breadcrumb ? `<div style="font-size: 0.78rem; color: var(--pm-text-muted, #94a3b8); margin-top: 2px;"><i class="bi bi-diagram-3 me-1"></i>${escHTML(activeInd.breadcrumb)}</div>` : ''}
        </div>
        <div>
          <button type="button" class="btn btn-sm btn-primary" id="btn-eval-position-now" style="font-weight: 700; border-radius: 10px; padding: 0.45rem 1rem; display: flex; align-items: center; gap: 6px;">
            <i class="bi bi-star-fill text-warning"></i>
            <span>Evaluar (1-5★)</span>
          </button>
        </div>
      </div>

      <!-- Mapa de Contenido Embebido (Unidades y Recorrido de Indicadores) -->
      <div class="pm-content-map-box" style="
        background: var(--pm-surface-2, rgba(255, 255, 255, 0.02));
        border: 1px solid var(--pm-border, rgba(255, 255, 255, 0.08));
        border-radius: 14px;
        padding: 1rem;
        margin-bottom: 1rem;
      ">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.85rem;">
          <div style="font-size: 0.78rem; font-weight: 800; color: var(--pm-text-muted); text-transform: uppercase;">
            <i class="bi bi-map-fill me-1 text-primary"></i> Mapa de Contenido de la Malla
          </div>
          <span style="font-size: 0.72rem; color: var(--pm-text-muted);">
            Toca cualquier indicador para evaluar
          </span>
        </div>

        <div class="pm-teacher-map-units-list" style="display: flex; flex-direction: column; gap: 1rem;">
          ${(route.unidades || []).map((unidad, uIdx) => `
            <div class="pm-unit-trail-card" style="
              background: var(--pm-surface, rgba(0,0,0,0.2));
              border: 1px solid var(--pm-border, rgba(255,255,255,0.06));
              border-radius: 12px;
              padding: 0.85rem;
            ">
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.65rem;">
                <div style="font-weight: 800; font-size: 0.88rem; color: var(--pm-text, #fff);">
                  <span style="display: inline-block; background: rgba(59, 130, 246, 0.15); color: #60a5fa; padding: 2px 8px; border-radius: 6px; font-size: 0.72rem; margin-right: 6px;">U${uIdx + 1}</span>
                  ${escHTML(unidad.nombre)}
                </div>
              </div>

              ${(unidad.objetivos || []).map((obj, oIdx) => `
                <div style="margin-left: 0.5rem; padding-left: 0.75rem; border-left: 2px dashed rgba(255,255,255,0.1); margin-bottom: 0.65rem;">
                  <div style="font-size: 0.78rem; font-weight: 700; color: var(--pm-text-muted); margin-bottom: 0.45rem;">
                    🎯 Obj ${uIdx + 1}.${oIdx + 1}: ${escHTML(obj.nombre)}
                  </div>
                  <div style="display: flex; flex-wrap: wrap; gap: 0.5rem;">
                    ${(obj.indicadores || []).map((ind) => {
                      const isCurrent = ind.id === activeInd.id
                      const evs = evalMap[ind.id] || []
                      const totalAlumnos = opts.alumnos?.length || 1
                      const aprobados = evs.filter((e) => (e.nota >= 3) || e.recovery_status === 'recuperado').length
                      const isCompleted = aprobados >= totalAlumnos && totalAlumnos > 0
                      const hasEvals = evs.length > 0

                      let nodeIcon = '⚪'
                      let nodeBorder = 'var(--pm-border, rgba(255,255,255,0.1))'
                      let nodeBg = 'var(--pm-surface-2, rgba(255,255,255,0.03))'

                      if (isCurrent) {
                        nodeIcon = '🎯'
                        nodeBorder = 'var(--pm-primary, #6366f1)'
                        nodeBg = 'rgba(99, 102, 241, 0.2)'
                      } else if (isCompleted) {
                        nodeIcon = '👑'
                        nodeBorder = 'rgba(16, 185, 129, 0.4)'
                        nodeBg = 'rgba(16, 185, 129, 0.1)'
                      } else if (hasEvals) {
                        nodeIcon = '⭐'
                        nodeBorder = 'rgba(59, 130, 246, 0.35)'
                        nodeBg = 'rgba(59, 130, 246, 0.08)'
                      }

                      return `
                        <button type="button" class="pm-inline-ind-node ${isCurrent ? 'pm-ind-node--active' : ''}" data-ind-id="${ind.id}" style="
                          display: inline-flex;
                          align-items: center;
                          gap: 6px;
                          background: ${nodeBg};
                          border: 1.5px solid ${nodeBorder};
                          border-radius: 10px;
                          padding: 6px 10px;
                          color: var(--pm-text, #fff);
                          font-size: 0.78rem;
                          font-weight: 600;
                          cursor: pointer;
                          transition: all 0.15s ease;
                          ${isCurrent ? 'box-shadow: 0 0 10px rgba(99, 102, 241, 0.4);' : ''}
                        " title="${escHTML(ind.nombre)} (${isCompleted ? 'Dominado' : hasEvals ? `${aprobados}/${totalAlumnos} aprobados` : 'Pendiente'})">
                          <span>${nodeIcon}</span>
                          <span style="max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escHTML(ind.nombre)}</span>
                          ${isCurrent ? '<span style="font-size:0.65rem; background:#6366f1; color:#fff; padding:1px 5px; border-radius:4px; font-weight:800;">ACTUAL</span>' : ''}
                        </button>
                      `
                    }).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Acciones de la Malla -->
      <div style="display: flex; gap: 0.6rem; align-items: center;">
        <button type="button" class="btn btn-sm btn-outline-primary flex-grow-1" id="btn-open-teacher-map" style="font-weight: 700; border-radius: 10px; padding: 0.55rem;">
          <i class="bi bi-signpost-2-fill me-1"></i> Abrir Mapa de Recorrido Pedagógico
        </button>
      </div>
    `

    treeContainer.querySelectorAll('.pm-inline-ind-node').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation()
        const iid = btn.dataset.indId
        const selected = indList.find((i) => i.id === iid)
        if (selected) {
          try { localStorage.setItem(storageKey, selected.id) } catch (_) {}
          opts.onIndicadorSelect?.(selected)
          renderTeacherRouteCard(route, indList)
        }
      })
    })

    treeContainer.querySelector('#btn-eval-position-now')?.addEventListener('click', (e) => {
      e.stopPropagation()
      opts.onIndicadorSelect?.(activeInd)
    })

    treeContainer.querySelector('#btn-open-teacher-map')?.addEventListener('click', async (e) => {
      e.stopPropagation()
      await abrirMapaDeRutas(claseId, opts.maestro, opts.fechaHoy)
    })
  }

  // Antes, sin guía ACM, esta card caía a un mini-CRUD propio sobre la tabla
  // `planificaciones` (objetivosEstructurados) — un cuarto sistema de registro
  // de contenido, aislado de maestro_routes. Auditoría: 0 de 3 filas reales en
  // esa tabla tenían objetivos estructurados; nadie lo estaba usando. Se
  // reemplaza por un CTA directo al Mapa de Rutas real (maestro_routes), el
  // mismo sistema que ya usan "Hoy", Asistencia (header) y la vista "Plan".
  function renderNoRouteMap() {
    if (!treeContainer) return

    treeContainer.innerHTML = `
      <div class="pm-plan-sin-guia-chip" style="margin-top:0; margin-bottom:0.75rem;">
        <i class="bi bi-info-circle me-1"></i>Esta clase no tiene guía ACM asignada
      </div>
      <div class="text-center p-4 text-muted bg-body-tertiary rounded-4 border border-secondary-subtle mb-3 w-100" style="font-size:0.85rem;">
        <i class="bi bi-signpost-2-fill d-block mb-2 fs-3 text-secondary"></i>
        <span>Usa tu propio Mapa de Rutas (Unidad → Objetivo → Indicador) para planificar y calificar esta clase.</span>
        <button type="button" class="btn btn-sm btn-primary mt-3" id="pm-btn-abrir-mapa-rutas" style="font-weight:700;">
          <i class="bi bi-signpost-2-fill me-1"></i> Abrir Mapa de Rutas
        </button>
      </div>
    `

    const btnAbrir = treeContainer.querySelector('#pm-btn-abrir-mapa-rutas')
    if (btnAbrir) {
      btnAbrir.onclick = async (e) => {
        e.stopPropagation()
        await abrirMapaDeRutas(claseId, opts.maestro, opts.fechaHoy)
      }
    }
  }

  init()

  function destroy() {
    cleanups.forEach((fn) => {
      try { fn() } catch {}
    })
    cleanups.length = 0
  }

  return {
    destroy,
    getActiveIndicador: () => {
      if (teacherActiveIndicador) return teacherActiveIndicador
      if (!weeklyPlan || !activeRoute) return null
      const currentItem = weeklyPlan.items.find((item) => item.week_number === activeRoute.current_week)
      return currentItem ? { id: currentItem.indicator_id, nombre: currentItem.topic } : null
    },
    refreshTree: async () => { await init() },
    getActivePlanificacionId: () => activeRoute?.weekly_plan_id || null,
  }
}
