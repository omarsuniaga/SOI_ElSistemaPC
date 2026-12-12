import { it, expect, vi, beforeEach } from 'vitest'
import { historicalFields, bindHistoricalForm } from '../components/HistoricalStudent.js'
import { registerHistoricalStudent } from '../api/alumnosApi.js'

vi.mock('../api/alumnosApi.js', () => ({ registerHistoricalStudent: vi.fn(async () => 'new') }))
vi.mock('../../../shared/components/AppModal.js', () => ({ AppModal: {} }))
vi.mock('../../../shared/components/AppToast.js', () => ({ AppToast: {} }))

let root
beforeEach(() => {
  vi.clearAllMocks()
  root = document.createElement('div')
  root.innerHTML = historicalFields('Juan Pérez')
  root.querySelector('[name=evidence]').value = 'Archivo 2023'
})

it('requires explicit confirmation and supporting evidence', async () => {
  const save = bindHistoricalForm(root, [], 'Finanzas')
  await expect(save()).rejects.toThrow(/Confirma/)
  root.querySelector('[name=verified]').checked = true
  root.querySelector('[name=evidence]').value = ''
  await expect(save()).rejects.toThrow(/referencia/)
  expect(registerHistoricalStudent).not.toHaveBeenCalled()
})

it.each([true, false])('blocks reordered matches even when active=%s', async active => {
  const save = bindHistoricalForm(root, [{name:'Perez Juan',active}], 'Finanzas')
  expect(root.querySelector('[name=verified]').disabled).toBe(true)
  await expect(save()).rejects.toThrow()
  expect(registerHistoricalStudent).not.toHaveBeenCalled()
})

it('saves a single inactive historical record without inferring dates, reason or debt', async () => {
  const save = bindHistoricalForm(root, [], 'Archivo institucional')
  root.querySelector('[name=verified]').checked = true
  expect(await save()).toMatchObject({id:'new',active:false,historical:true})
  expect(registerHistoricalStudent).toHaveBeenCalledWith({
    full_name:'Juan Pérez', evidence:'Archivo 2023', origin:'Archivo institucional',
    verified:true, participation_year:null, instrument:'',
  })
})
