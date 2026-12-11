import { describe, it, expect } from 'vitest'
import {
  construirListaPendientes,
  diasEntre,
  etiquetaAtraso,
  nombreCorto,
  pagina,
  restarDias,
  separarClasesPorRol,
  suplenciasPorCubrir,
} from '../hoyPendientesService.js'

const OMAR = 'omar'
const DYAK = 'dyak'

describe('separarClasesPorRol', () => {
  const clases = [
    { id: '1B', maestro_principal_id: OMAR, maestro_suplente_id: DYAK },
    { id: 'propia', maestro_principal_id: DYAK, maestro_suplente_id: null },
    { id: 'directa', maestro_principal_id: OMAR, maestro_suplente_id: DYAK, maestro_id: DYAK },
  ]

  it('marca como suplencia solo las clases donde el maestro es suplente y no titular', () => {
    const { propias, suplencias } = separarClasesPorRol(clases, DYAK, new Map([[OMAR, 'Omar Eduardo Suniaga']]))
    expect(suplencias.map((c) => c.id)).toEqual(['1B'])
    expect(suplencias[0].titularNombre).toBe('Omar Eduardo Suniaga')
    expect(propias.map((c) => c.id)).toEqual(['propia', 'directa'])
  })

  it('para el titular todas son propias', () => {
    const { suplencias } = separarClasesPorRol(clases, OMAR)
    expect(suplencias).toHaveLength(0)
  })
})

describe('construirListaPendientes', () => {
  const hoy = '2026-12-11'
  const estados = [
    { clase_id: 'a', clase_nombre: 'A', fecha: '2026-12-05', hora_inicio: '09:00', estado: 'vencida', dias_atraso: 6 },
    { clase_id: 'b', clase_nombre: 'B', fecha: '2026-12-10', hora_inicio: '15:00', estado: 'pendiente', dias_atraso: 1 },
    { clase_id: 'b', clase_nombre: 'B', fecha: '2026-12-10', hora_inicio: '17:00', estado: 'pendiente', dias_atraso: 1 },
    { clase_id: 'c', clase_nombre: 'C', fecha: '2026-12-10', hora_inicio: '17:00', estado: 'pendiente', dias_atraso: 1 },
    { clase_id: 'd', clase_nombre: 'D', fecha: '2026-12-09', estado: 'registrada' },
    { clase_id: 'e', clase_nombre: 'E', fecha: '2026-12-08', estado: 'exonerada' },
    { clase_id: 'f', clase_nombre: 'F', fecha: hoy, estado: 'pendiente' },
  ]

  it('deja solo pendientes y vencidas anteriores a hoy, de la más reciente a la más antigua', () => {
    const lista = construirListaPendientes(estados, hoy)
    expect(lista.map((p) => `${p.clase_id}@${p.fecha}`)).toEqual([
      'c@2026-12-10',
      'b@2026-12-10',
      'a@2026-12-05',
    ])
  })

  it('no duplica una clase con dos bloques el mismo día', () => {
    const lista = construirListaPendientes(estados, hoy)
    expect(lista.filter((p) => p.clase_id === 'b')).toHaveLength(1)
  })

  it('tolera entrada vacía', () => {
    expect(construirListaPendientes(null, hoy)).toEqual([])
  })

  it('calcula el atraso si la RPC no lo trae', () => {
    const [p] = construirListaPendientes([{ clase_id: 'x', fecha: '2026-12-08', estado: 'vencida' }], hoy)
    expect(p.dias_atraso).toBe(3)
  })
})

describe('utilidades', () => {
  it('fechas', () => {
    expect(restarDias('2026-12-01', 1)).toBe('2026-11-30')
    expect(diasEntre('2026-11-30', '2026-12-11')).toBe(11)
  })

  it('etiquetas', () => {
    expect(etiquetaAtraso(1)).toBe('Ayer')
    expect(etiquetaAtraso(4)).toBe('Hace 4 días')
    expect(nombreCorto('Omar Eduardo Suniaga')).toBe('Omar Suniaga')
    expect(nombreCorto(null)).toBe('el titular')
  })

  it('pagina para la carga progresiva al hacer scroll', () => {
    const items = Array.from({ length: 32 }, (_, i) => i)
    expect(pagina(items, 0, 15)).toHaveLength(15)
    expect(pagina(items, 2, 15)).toEqual([30, 31])
    expect(pagina(items, 3, 15)).toEqual([])
  })
})

describe('suplenciasPorCubrir', () => {
  const s1 = { clase: { id: '1B' }, horario: { hora_inicio: '17:00' } }
  const s2 = { clase: { id: '2B' }, horario: { hora_inicio: '15:30' } }

  it('solo las que ya empezaron y nadie registró', () => {
    const ahora = 16 * 60 // 16:00
    expect(suplenciasPorCubrir([s1, s2], new Set(), ahora)).toEqual([s2])
    expect(suplenciasPorCubrir([s1, s2], new Set(['2B']), ahora)).toEqual([])
  })
})
