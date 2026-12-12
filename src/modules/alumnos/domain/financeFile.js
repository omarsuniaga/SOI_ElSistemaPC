import { pdfRows } from './financeReview.js'

export async function readFinanceFile(file) {
  if (!file || file.size > 8 * 1024 * 1024) throw Error('Selecciona un archivo de hasta 8 MB.')
  const data = await file.arrayBuffer()
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    pdf.GlobalWorkerOptions.workerSrc = worker.default
    const task = pdf.getDocument({ data, isEvalSupported: false, useSystemFonts: true })
    try {
      const doc = await task.promise
      if (doc.numPages > 100) throw Error('Divide el PDF en archivos de hasta 100 páginas.')
      const rows = []
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n)
        const { items } = await page.getTextContent()
        const lines = pdfRows(items)
        if (!lines.length) throw Error('La página ' + n + ' no tiene texto legible. Usa Excel o un PDF con texto seleccionable.')
        rows.push(...lines)
      }
      return [{ name: 'PDF · ' + doc.numPages + ' pág.', rows }]
    } finally {
      await task.destroy()
    }
  }
  if (!/\.xlsx?$/i.test(file.name)) throw Error('Usa Excel (.xlsx o .xls) o PDF.')
  const xlsx = await import('xlsx')
  const book = xlsx.read(data, { type: 'array', cellFormula: false, cellHTML: false, sheetRows: 5001 })
  return book.SheetNames.map(name => {
    const sheet = book.Sheets[name]
    const range = xlsx.utils.decode_range(sheet['!fullref'] || sheet['!ref'] || 'A1')
    if (range.e.r >= 5000 || range.e.c >= 100) throw Error('Usa una hoja de hasta 5000 filas y 100 columnas.')
    return { name, rows: xlsx.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '', blankrows: false }) }
  }).filter(sheet => sheet.rows.length)
}
