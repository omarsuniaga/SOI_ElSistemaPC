import { AppModal } from '../../../shared/components/AppModal.js'
import { escapeHTML as esc } from '../utils/alumnosUtils.js'
import { reviewDirectory } from '../api/alumnosApi.js'
import { compareRoster, extractNames, suggestColumn } from '../domain/financeReview.js'
import { readFinanceFile } from '../domain/financeFile.js'

import { historicalFields, bindHistoricalForm } from './HistoricalStudent.js'

export function openFinanceReview(refresh) {
  AppModal.open({
    title: 'Comparar con Finanzas', size: 'lg', hideSave: true, cancelText: 'Cerrar',
    body: `
      <p>Finanzas reporta falta de pago. El SOI indica si la matrícula está activa. Comparar no cambia expedientes. El archivo se procesa en este dispositivo.</p>
      <label class="w-100">Excel o PDF con texto · máximo 8 MB
        <input type="file" accept=".xls,.xlsx,.pdf" class="form-control" />
      </label>
      <section hidden>
        <div class="row g-2 my-2">
          <label class="col-sm-4">Hoja<select class="form-select"></select></label>
          <label class="col-sm-4">Nombre<select class="form-select"></select></label>
          <label class="col-sm-4">Apellidos<select class="form-select"></select></label>
        </div>
        <label class="w-100">Revisa los nombres antes de comparar. Deja uno por línea y elimina títulos o totales.
          <textarea class="form-control" rows="7"></textarea>
        </label>
        <div class="d-flex gap-3 align-items-center my-3"><output></output>
          <button type="button" class="btn btn-primary">Comparar</button></div>
      </section>
      <div role="status"></div><div data-results></div>`,
    onShow(root) {
      const file = root.querySelector('input')
      const section = root.querySelector('section')
      const [sheet, first, last] = section.querySelectorAll('select')
      const preview = section.querySelector('textarea')
      const compare = section.querySelector('button')
      const status = root.querySelector('[role=status]')
      const results = root.querySelector('[data-results]')
      let sheets
      let version = 0
      const names = () => preview.value.split(/\n/).map(n => n.trim()).filter(Boolean)
      function reset() {
        version++
        results.replaceChildren()
        status.textContent = ''
        const count = names().length
        section.querySelector('output').textContent = count + ' filas'
        compare.disabled = !count
      }
      function populate() {
        const cols = [...new Set([first.value, last.value].filter(Boolean).map(Number))]
        preview.value = extractNames(sheets[sheet.value].rows, cols).join('\n')
        reset()
      }
      function selectSheet() {
        const rows = sheets[sheet.value].rows
        const width = rows.reduce((max, row) => Math.max(max, row.length), 1)
        first.replaceChildren()
        last.replaceChildren(new Option('Ya incluidos', ''))
        for (let i = 0; i < width; i++) {
          const sample = rows.find(row => row[i])?.[i] || ''
          for (const select of [first, last]) select.add(new Option((i + 1) + ' · ' + String(sample).slice(0, 32), i))
        }
        first.value = String(suggestColumn(rows))
        populate()
      }
      preview.oninput = reset
      first.onchange = last.onchange = populate
      sheet.onchange = selectSheet
      file.onchange = async () => {
        reset()
        section.hidden = true
        file.disabled = true
        status.textContent = 'Leyendo el archivo…'
        try {
          sheets = await readFinanceFile(file.files[0])
          if (!sheets.length) throw Error('El archivo está vacío.')
          sheet.replaceChildren(...sheets.map((s,i) => new Option(s.name,i)))
          selectSheet()
          section.hidden = false
        } catch (error) {
          status.textContent = 'No se pudo leer el archivo. ' + error.message
        } finally {
          file.value = ''
          file.disabled = false
        }
      }
      function renderComparison(directory) {
        const groups = compareRoster(names(), directory)
        status.textContent = names().length + ' filas de Finanzas · ' + directory.filter(s => s.active === false).length +
          ' inactivos del SOI · ' + directory.length + ' expedientes totales. Los resultados son por nombre, no un conteo de personas únicas.'
        results.innerHTML = Object.entries(groups).map(([label, rows]) => {
          const absent = label.startsWith('Inactivos del')
          const missing = label.startsWith('Sin coincidencia')
          return `<details class="border rounded p-2 mt-2" ${rows.length && !label.includes('coincidentes') ? 'open' : ''}>
            <summary class="fw-bold">${label} (${rows.length})</summary>
            <div class="table-responsive"><table class="table table-sm text-break"><thead><tr>
              <th>Nombre</th><th>Finanzas</th><th>SOI y revisión</th></tr></thead>
              <tbody>${rows.map(([name,note]) => `<tr>
                <td>${esc(name)}</td><td>${absent ? 'No figura' : 'En el listado'}</td>
                <td>${esc(note)}${missing ? '<button type="button" class="btn btn-sm btn-outline-primary d-block" data-add>Revisar alta histórica</button>' : ''}</td>
              </tr>`).join('')}</tbody></table></div>
          </details>`
        }).join('')
        for (const button of results.querySelectorAll('[data-add]')) {
          button.onclick = () => {
            results.querySelector('[data-editor]')?.remove()
            const row = button.closest('tr')
            const editor = document.createElement('tr')
            editor.dataset.editor = ''
            editor.innerHTML = `<td colspan="3">${historicalFields(row.cells[0].textContent)}
              <div class="text-danger" role="alert"></div>
              <button type="button" class="btn btn-primary btn-sm" data-save>Guardar como inactivo</button>
              <button type="button" class="btn btn-light btn-sm" data-cancel>Cancelar</button></td>`
            row.after(editor)
            const submit = bindHistoricalForm(editor, directory, 'Finanzas')
            editor.querySelector('[data-cancel]').onclick = () => editor.remove()
            editor.querySelector('[data-save]').onclick = async () => {
              const revision = version
              const controls = [...root.querySelectorAll('button, input, textarea, select')].filter(el => !el.disabled)
              try {
                const pending = submit()
                controls.forEach(el => { el.disabled = true })
                const student = await pending
                refresh(student)
                if (version === revision && results.isConnected) {
                  renderComparison([...directory, student])
                  status.textContent = 'Registro histórico guardado. ' + status.textContent
                }
              } catch (e) {
                editor.querySelector('[role=alert]').textContent = e.message
              } finally {
                controls.forEach(el => { el.disabled = false })
              }
            }
          }
        }
      }
      compare.onclick = async () => {
        const request = ++version
        compare.disabled = true
        results.replaceChildren()
        status.textContent = 'Consultando el SOI…'
        try {
          const directory = await reviewDirectory()
          if (request !== version) return
          renderComparison(directory)
        } catch {
          status.textContent = 'No se pudo consultar el directorio. Comprueba tu acceso administrativo.'
        } finally {
          if (request === version) compare.disabled = false
        }
      }
    },
  })
}
