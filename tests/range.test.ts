import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankVehicle, defaultCostAssumptions as a } from '@/lib/defaults'
import { estimateRange, chargeWindow } from '@/lib/range'

test('场景折扣乘以 CLTC，未知里程保持为空', () => {
  assert.equal(estimateRange(700, 70), 490)
  assert.equal(estimateRange(null, 85), null)
})

test('10%–80% 只采用同区间时间，成本按公共电价和表侧损耗估算', () => {
  const v = blankVehicle()
  const p = v.specs.powertrain
  p.fastChargeTimeMin = 9
  p.fastChargeSoc = '30–80%'
  p.batteryKwh = 90
  assert.equal(chargeWindow(v, a).minutes, null)
  assert.equal(Math.round(chargeWindow(v, { ...a, publicPrice: 2, chargeLossRatio: 0.1 }).cost!), 140)
  p.fastChargeSoc = 'SOC 10% 至 80%'
  p.batteryKwh = null
  assert.deepEqual(chargeWindow(v, a), { minutes: 9, cost: null })
  v.energyType = '燃油'
  assert.equal(chargeWindow(v, a).minutes, null)
})
