import { AppModal } from '../../../shared/components/AppModal.js'
import { AppToast } from '../../../shared/components/AppToast.js'
import { escapeHTML as esc } from '../utils/alumnosUtils.js'
import { reasonCatalog, saveReasonCatalog, withdrawalHistory, saveWithdrawal } from '../api/alumnosApi.js'

const defaults = `[Estudios y horarios]
Horario escolar incompatible
Cambio de jornada escolar
Carga académica
Rendimiento escolar
Estudios universitarios
Otras actividades extracurriculares
[Familia y trabajo]
Decisión familiar
Falta de acompañamiento familiar
Situación familiar
Salud
Mudanza
Migración
Trabajo del alumno
Horario laboral de los padres
[Economía y transporte]
Dificultades económicas
Transporte
Distancia a la sede
Costo de materiales o instrumento
[Música y motivación]
Pérdida de interés
La experiencia no cumplió sus expectativas
Desinterés por el instrumento asignado
Preferencia por otro instrumento
Dificultad para avanzar
Falta de tiempo para practicar
Preferencia por otras actividades
Traslado a otra institución musical
[Institución]
Horario del Sistema incompatible
Metodología de enseñanza
Relación con el docente
Integración con compañeros
Organización institucional
Falta de cupo o instrumento
Decisión institucional
[Otros]
Inasistencias reiteradas
Retiro sin aviso
Pérdida de contacto
Culminación del programa
Motivo desconocido
Otro`

export function parseCatalog(text) {
  const groups = []
  const seen = new Set()
  for (const line of text.split('\n').map(l => l.trim()).filter(Boolean)) {
    if (line.length > 120) throw Error('Cada línea admite hasta 120 caracteres.')
    if (/^\[.+\]$/.test(line)) {
      groups.push({ label: line.slice(1,-1), reasons: [] })
    } else if (!line.startsWith('#')) {
      if (!groups.length) throw Error('Escribe primero una categoría entre corchetes.')
      const key = line.toLowerCase()
      if (seen.has(key)) throw Error('Motivo repetido: ' + line)
      seen.add(key)
      groups.at(-1).reasons.push(line)
    }
  }
  if (!seen.size) throw Error('Incluye al menos un motivo.')
  return groups.filter(g => g.reasons.length)
}

export async function openCatalog() {
  const catalog = await reasonCatalog() ?? defaults
  AppModal.open({
    title: 'Configurar motivos de retiro',
    body: `<p>Escribe cada categoría entre corchetes y cada motivo en su propia línea. Reordena las líneas o agrega # al inicio de un motivo para desactivarlo. Los registros anteriores conservan su texto.</p>
      <textarea aria-label="Catálogo de motivos" class="form-control" rows="14" maxlength="12000">${esc(catalog)}</textarea>`,
    onSave: async root => {
      try {
        const value = root.querySelector('textarea').value.trim()
        parseCatalog(value)
        await saveReasonCatalog(value)
        AppToast.success('Motivos actualizados')
        return true
      } catch (e) { AppToast.error(e.message); return false }
    },
  })
}

const options = (list, value) => list.map(v => `<option ${v === value ? 'selected' : ''}>${esc(v)}</option>`).join('')
const select = (label, key, list, value) => `<label class="col-sm-6">${label}<select class="form-select" name="${key}">${options(list,value)}</select></label>`

export async function withdrawalForm(value = {}) {
  const groups = parseCatalog(await reasonCatalog() ?? defaults)
  const existing = [value.primary, ...value.secondary || []].filter(Boolean)
  const old = existing.filter(v => !groups.some(g => g.reasons.includes(v)))
  if (old.length) groups.push({ label: 'Históricos', reasons: old })
  return `<fieldset data-withdrawal class="mt-3">
    <label class="w-100">Motivo principal
      <select class="form-select" name="primary"><option value="">Sin registrar</option>
        ${groups.map(g => `<optgroup label="${esc(g.label)}">${options(g.reasons, value.primary)}</optgroup>`).join('')}
      </select>
    </label>
    <details class="my-2"><summary>Motivos adicionales (${value.secondary?.length || 0})</summary>
      <div style="max-height:210px; overflow:auto">
      ${groups.map(g => `<strong class="d-block mt-2">${esc(g.label)}</strong>${g.reasons.map(r =>
        `<label class="d-block"><input type="checkbox" name="secondary" value="${esc(r)}" ${value.secondary?.includes(r) ? 'checked' : ''}> ${esc(r)}</label>`).join('')}`).join('')}
      </div>
    </details>
    <div class="row g-2">
      ${select('Situación','type',['Por confirmar','Temporal','Definitivo','Culminación'],value.type)}
      ${select('Posible regreso','returning',['Por determinar','Sí','No'],value.returning)}
      ${select('Fuente','source',['Desconocida','Alumno','Representante','Maestro','Administración'],value.source)}
      <label class="col-sm-6">Fecha de retiro, si se conoce<input class="form-control" type="date" name="date" value="${esc(value.date || '')}"></label>
      <label>Observaciones opcionales<textarea name="notes" class="form-control" maxlength="600" placeholder="Evita datos médicos o familiares sensibles.">${esc(value.notes || '')}</textarea></label>
    </div>
  </fieldset>`
}

export function readWithdrawal(root) {
  const form = root?.querySelector('[data-withdrawal]')
  if (!form) return null
  const fields = [...form.querySelectorAll('select, textarea, input[type=date]')]
  const data = Object.fromEntries(fields.map(f => [f.name, f.value.trim()]))
  data.secondary = [...form.querySelectorAll('input:checked')].map(f => f.value).filter(v => v !== data.primary)
  if (!data.primary) {
    if (data.secondary.length || fields.some(f => f.tagName === 'SELECT' ? f.selectedIndex > 0 : f.value)) throw Error('Selecciona el motivo principal.')
    return null
  }
  if ([data.primary, ...data.secondary].includes('Otro') && !data.notes) throw Error('Especifica el otro motivo en observaciones.')
  data.date ||= null
  return data
}

export async function openWithdrawal(student, refresh) {
  const history = await withdrawalHistory(student.id)
  const current = history[0]
  if (!current || current.status === 'activo') throw Error('Revisa el historial y actualiza la lista antes de continuar.')
  const form = await withdrawalForm(current.details || {})
  const events = history.map(e => {
    const d = e.details
    const label = e.status === 'registro_historico' ? [e.legacy, d?.primary].filter(Boolean).join(' · ') : e.status === 'activo' ? 'Reactivación' : d?.primary || e.legacy || 'Retiro sin motivo registrado'
    return `<li>${esc(e.date || 'Sin fecha de registro')} · ${esc(label)}
      <small class="d-block">${esc([...(d?.secondary || []), d?.type, d?.date, d?.source, d?.returning && 'Regreso: ' + d.returning, d?.notes, e.revision, e.author].filter(Boolean).join(' · '))}</small></li>`
  }).join('')
  AppModal.open({
    title: 'Motivo de retiro',
    body: `<strong>${esc(student.nombre || student.nombre_completo)}</strong>${form}
      <details class="mt-3 text-break"><summary>Historial de bajas y reactivaciones</summary><ol>${events}</ol></details>`,
    onSave: async root => {
      try {
        const data = readWithdrawal(root)
        if (!data) throw Error('Selecciona un motivo o indica que se desconoce.')
        await saveWithdrawal(student.id, data, current)
        refresh(data.primary)
        AppToast.success('Motivo guardado')
        return true
      } catch (e) { AppToast.error(e.message); return false }
    },
  })
}
