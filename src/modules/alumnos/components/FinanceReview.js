import { AppModal } from '../../../shared/components/AppModal.js'
import { escapeHTML as esc } from '../utils/alumnosUtils.js'
import { reviewDirectory } from '../api/alumnosApi.js'
import { compareRoster, extractNames, suggestColumn } from '../domain/financeReview.js'
import { readFinanceFile } from '../domain/financeFile.js'

export function openFinanceReview() {
  AppModal.open({
    title: 'Comparar con Finanzas', size: 'lg', hideSave: true, cancelText: 'Cerrar',
    body: `
      <p>El archivo se procesa en este dispositivo. Se consulta todo el directorio del SOI, sin filtros ni cambios de matrícula.</p>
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
      compare.onclick = async () => {
        const request = ++version
        compare.disabled = true
        results.replaceChildren()
        status.textContent = 'Consultando el SOI…'
        try {
          const directory = await reviewDirectory()
          if (request !== version) return
          const groups = compareRoster(names(), directory)
          status.textContent = names().length + ' filas de Finanzas · ' + directory.filter(s => s.active === false).length +
            ' inactivos del SOI. Comprueba las diferencias y los homónimos antes de actuar.'
          results.innerHTML = Object.entries(groups).map(([label, rows]) =>
            `<details class="border rounded p-2 mt-2" ${rows.length && !label.includes('coincidentes') ? 'open' : ''}>
              <summary class="fw-bold">${label} (${rows.length})</summary>
              <ol class="text-break">${rows.map(([name, note]) => `<li>${esc(name)}<small class="d-block text-muted">${esc(note)}</small></li>`).join('')}</ol>
            </details>`).join('')
        } catch {
          status.textContent = 'No se pudo consultar el directorio. Comprueba tu acceso administrativo.'
        } finally {
          if (request === version) compare.disabled = false
        }
      }
    },
  })
}
