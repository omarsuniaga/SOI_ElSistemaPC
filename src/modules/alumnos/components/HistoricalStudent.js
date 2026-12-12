import { escapeHTML as esc } from '../utils/alumnosUtils.js'
import { AppModal } from '../../../shared/components/AppModal.js'
import { AppToast } from '../../../shared/components/AppToast.js'
import { registerHistoricalStudent, reviewDirectory } from '../api/alumnosApi.js'
import { nameKey } from '../domain/financeReview.js'

const key = name => nameKey(name).split(' ').sort().join(' ')

export function historicalFields(name = '') {
  return `<fieldset class="p-2 border rounded" data-historical>
    <legend class="fs-6">Agregar al archivo histórico</legend>
    <p>Registra solo a quien participó y ya se retiró. Si sigue activo, verifica su inscripción. La falta de pago por sí sola no demuestra retiro.</p>
    <label class="w-100">Nombre completo<input class="form-control" name="full_name" maxlength="150" value="${esc(name)}" required></label>
    <div data-similar class="small text-break my-2"></div>
    <label class="w-100">Referencia que confirma su participación y retiro
      <input class="form-control" name="evidence" maxlength="180" placeholder="Ej. Registro de asistencia y constancia de retiro, 2023" required>
    </label>
    <div class="row g-2 my-1">
      <label class="col-sm-6">Año de participación, si se conoce<input class="form-control" name="participation_year" type="number" min="1900" max="${new Date().getFullYear()}"></label>
      <label class="col-sm-6">Instrumento, si se conoce<input class="form-control" name="instrument" maxlength="80"></label>
    </div>
    <label class="mt-2"><input name="verified" type="checkbox"> Verifiqué su identidad, participación y retiro. Confirmo que no existe otro expediente.</label>
  </fieldset>`
}

export function bindHistoricalForm(root, directory, origin) {
  const form = root.querySelector('[data-historical]')
  const input = form.querySelector('[name=full_name]')
  const verified = form.querySelector('[name=verified]')
  const similar = form.querySelector('[data-similar]')
  function check() {
    const words = nameKey(input.value).split(' ').filter(w => w.length > 2)
    const candidates = directory.filter(s => {
      const parts = nameKey(s.name).split(' ')
      return words.filter(w => parts.includes(w)).length >= 2 || key(input.value) === key(s.name)
    })
    verified.disabled = candidates.some(s => key(input.value) === key(s.name))
    verified.checked = false
    similar.textContent = (verified.disabled ? 'Ya existe un nombre equivalente. ' : '') +
      (candidates.length ? 'Revisa posibles coincidencias: ' + candidates.map(s =>
        [s.name, s.instrument, s.active ? 'Activo' : 'Inactivo'].filter(Boolean).join(' · ')).join(' / ') : '')
  }
  input.oninput = check
  check()
  return async () => {
    const fields = Object.fromEntries([...form.querySelectorAll('input')].map(f => [f.name, f.value.trim()]))
    if (!nameKey(fields.full_name).includes(' ') || /[0-9<>@]/.test(fields.full_name) ||
      fields.evidence.length < 5 || form.querySelector('input:invalid')) throw Error('Revisa el nombre completo, la referencia y el año.')
    if (verified.disabled || !verified.checked) throw Error('Confirma la revisión de identidad y retiro.')
    const entry = { ...fields, verified: true, origin, participation_year: Number(fields.participation_year) || null }
    const id = await registerHistoricalStudent(entry)
    return { id, name: fields.full_name, instrument: fields.instrument, active: false, historical: true }
  }
}

export async function openHistoricalStudent(refresh) {
  const directory = await reviewDirectory()
  let submit
  AppModal.open({
    title: 'Registro histórico', saveText: 'Guardar como inactivo', body: historicalFields(),
    onShow(root) { submit = bindHistoricalForm(root, directory, 'Archivo institucional') },
    async onSave() {
      try {
        refresh(await submit())
        AppToast.success('Expediente histórico registrado')
        return true
      } catch (e) { AppToast.error(e.message); return false }
    },
  })
}
