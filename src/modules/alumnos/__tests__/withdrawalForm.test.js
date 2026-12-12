import { it, expect, vi } from 'vitest'
import { parseCatalog, withdrawalForm, readWithdrawal } from '../components/WithdrawalForm.js'
vi.mock('../api/alumnosApi.js', () => ({ reasonCatalog: async () => '[Causas]\nEstudios\nTrabajo\n#Horario\nOtro' }))
vi.mock('../../../shared/components/AppModal.js', () => ({ AppModal: {} }))
vi.mock('../../../shared/components/AppToast.js', () => ({ AppToast: {} }))

it('retains historical values even when disabled, without duplicating the primary reason', async () => {
  const root = document.createElement('div')
  root.innerHTML = await withdrawalForm({primary:'Horario', secondary:['Trabajo'], notes:'<img src=x>'})
  expect(root.querySelector('img')).toBeNull()
  expect(readWithdrawal(root)).toMatchObject({primary:'Horario', secondary:['Trabajo'], date:null})
  root.querySelector('[name=primary]').value = 'Trabajo'
  expect(readWithdrawal(root).secondary).toEqual([])
})
it('allows an unrecorded withdrawal but rejects incomplete details', async () => {
  const root = document.createElement('div')
  root.innerHTML = await withdrawalForm()
  expect(readWithdrawal(root)).toBeNull()
  root.querySelector('[name=primary]').value = 'Otro'
  expect(() => readWithdrawal(root)).toThrow(/Especifica/)
  expect(() => parseCatalog('[Grupo]\nEstudios\nestudios')).toThrow(/repetido/)
})
