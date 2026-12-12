import { describe, it, expect } from 'vitest'
import { compareRoster, extractNames, nameKey, pdfRows, suggestColumn } from '../domain/financeReview.js'

describe('finance roster review', () => {
  it('keeps both directions, active records, homonyms, swapped order and duplicates separate', () => {
    const directory = [
      {id:1, name:'Ana Pérez', active:false},
      {id:2, name:'Luis Díaz', active:true},
      {id:3, name:'Juan Gil', active:false},
      {id:4, name:'Eva Rey', active:true},
      {id:5, name:'Eva Rey', active:false},
      {id:6, name:'Sara Paz', active:false},
    ]
    const groups = compareRoster(['ANA PEREZ','Ana  Pérez','Luis Díaz','Eva Rey','Paz, Sara','Clara Díaz'], directory)
    expect(Object.values(groups).map(rows => rows.map(row => row[0]))).toEqual([
      ['Luis Díaz'], ['Clara Díaz'], ['Juan Gil'], ['Eva Rey','Paz, Sara'], ['Ana  Pérez'], ['ANA PEREZ'],
    ])
    expect(nameKey('Peña')).not.toBe(nameKey('Pena'))
    expect(directory[1].active).toBe(true)
  })
  it('supports separate surname columns, repeated headers and footers', () => {
    const rows = [['Nº','Nombre','Apellidos'], ['1','Luis','Gómez'], ['Nº','Nombre','Apellidos'],['','Página 2']]
    expect(suggestColumn(rows)).toBe(1)
    expect(extractNames(rows,[1,2])).toEqual(['Luis Gómez'])
  })
  it('groups PDF fragments into lines and columns', () => {
    const item = (str,x,y,width=10) => ({str,transform:[1,0,0,1,x,y],width,height:9})
    expect(pdfRows([item('Pérez',55,49),item('Ana',32,50,20),item('1',0,50),item('2',0,30)]))
      .toEqual([['1','Ana Pérez'],['2']])
  })
})
