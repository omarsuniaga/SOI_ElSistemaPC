export function nameKey(name) {
  return String(name ?? '').normalize('NFC').toLocaleLowerCase('es')
    .replace(/ñ/g, '\u0001').normalize('NFD').replace(/\p{M}/gu, '').replace(/\u0001/g, 'ñ')
    .replace(/[^\p{L}]+/gu, ' ').trim()
}

const tokens = key => key.split(' ').sort().join(' ')
function group(rows, getKey) {
  const index = new Map()
  for (const row of rows) {
    const key = getKey(row)
    if (!index.has(key)) index.set(key, [])
    index.get(key).push(row)
  }
  return index
}

export function compareRoster(names, directory) {
  const groups = {
    'Activos en el SOI según nombre': [],
    'Sin coincidencia exacta en el SOI': [],
    'Inactivos del SOI sin coincidencia en el archivo': [],
    'Revisar identidad o formato': [],
    'Filas repetidas en Finanzas': [],
    'Inactivos coincidentes por nombre': [],
  }
  const [active, missing, onlyHere, review, duplicates, matches] = Object.values(groups)
  const byName = group(directory, s => nameKey(s.name))
  const byTokens = group(directory, s => tokens(nameKey(s.name)))
  const seen = new Set()
  const accounted = new Set()
  const describe = s => [s.name || 'Sin nombre', s.instrument, s.active === true ? 'Activo' : s.active === false ? 'Inactivo' : 'Estado desconocido', s.id].filter(Boolean).join(' · ')
  for (const name of names) {
    const key = nameKey(name)
    if (!key || !key.includes(' ') || /\d/.test(name)) {
      review.push([name, 'Verifica el nombre completo'])
      continue
    }
    if (seen.has(key)) {
      duplicates.push([name, 'Ya aparece en el archivo'])
      continue
    }
    seen.add(key)
    const exact = byName.get(key) || []
    const candidates = exact.length ? exact : byTokens.get(tokens(key)) || []
    if (!candidates.length) {
      missing.push([name, 'Verifica variantes de escritura'])
      continue
    }
    candidates.forEach(s => accounted.add(s.id))
    if (exact.length !== 1 || typeof exact[0].active !== 'boolean') {
      review.push([name, candidates.map(describe).join(' / ')])
    } else {
      const s = exact[0]
      ;(s.active ? active : matches).push([name, describe(s)])
    }
  }
  for (const s of directory) {
    if (s.active === false && !accounted.has(s.id)) onlyHere.push([s.name || 'Sin nombre', describe(s)])
  }
  return groups
}

// Agrupar por línea y separar columnas por el espacio entre fragmentos.
export function pdfRows(items) {
  const lines = []
  for (const item of items.filter(i => i.str?.trim()).sort((a,b) => b.transform[5] - a.transform[5])) {
    const y = item.transform[5]
    if (!lines.length || Math.abs(lines.at(-1).y - y) > 2) lines.push({ y, parts: [] })
    lines.at(-1).parts.push(item)
  }
  return lines.map(({ parts }) => {
    const cells = []
    let right = -Infinity
    for (const part of parts.sort((a,b) => a.transform[4] - b.transform[4])) {
      const x = part.transform[4]
      if (x - right > Math.max(part.height || 0, 8)) cells.push(part.str.trim())
      else cells[cells.length - 1] += (x - right > 1 ? ' ' : '') + part.str.trim()
      right = x + part.width
    }
    return cells
  })
}

const isHeader = value => /^(nombre(s)?( completo(s)?| y apellidos?| del alumno| del estudiante)?|alumnos?|estudiantes?|apellidos y nombres|beneficiario)$/.test(nameKey(value))
export function suggestColumn(rows) {
  for (const row of rows.slice(0, 20)) {
    const index = row.findIndex(isHeader)
    if (index !== -1) return index
  }
  const scores = []
  rows.forEach(row => row.forEach((cell, i) => {
    scores[i] = (scores[i] || 0) + Number(nameKey(cell).includes(' ') && !/\d/.test(cell))
  }))
  return Math.max(0, scores.indexOf(Math.max(...scores)))
}

export function extractNames(rows, columns) {
  return rows.flatMap(row => {
    const cells = columns.map(i => String(row[i] ?? '').trim())
    if (cells.some(isHeader)) return []
    const name = cells.join(' ').trim().replace(/^\d+\s*[.)-]?\s+/, '')
    return name && !/^(página|pagina|total)\b/i.test(name) ? [name] : []
  })
}
