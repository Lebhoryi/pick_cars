import assert from 'node:assert/strict'
import test from 'node:test'
import type { CostAssumptions, EnergyType } from '@/types'
import { blankQuote, blankVehicle, defaultCostAssumptions, defaultSettings } from '@/lib/defaults'
import { breakEvenLanding, chargingCost, computeCost } from '@/lib/cost'
import { vehiclePriceInfo } from '@/lib/price'

function calculate(type: EnergyType, landing: number | null, overrides: Partial<CostAssumptions> = {}, residual: number | null = 40) {
  const vehicle = blankVehicle({ energyType: type })
  vehicle.specs.powertrain.consumption = 18
  vehicle.specs.basic.residualRate = residual
  const quotes = landing === null ? [] : [blankQuote(vehicle.id, { dealerPrice: landing, insurance: 0, plateFee: 0, taxOverride: 0 })]
  return computeCost(vehicle, vehiclePriceInfo(vehicle, quotes, defaultSettings()), {
    ...defaultCostAssumptions, annualKm: 10000, homeChargeRatio: 0.5, homePrice: 0.5, publicPrice: 1.5,
    chargeLossRatio: 0.1, fuelConsumption: 6, fuelPrice: 8, hybridElectricRatio: 0.75, ...overrides,
  })
}

function close(value: number | null, expected: number) {
  assert.ok(value !== null && Math.abs(value - expected) < 1e-6, `${value} ≠ ${expected}`)
}

test('纯电按电表侧电量计费，可另指定公共充电单价', () => {
  const car = calculate('纯电', 100000)
  close(car.electricPerYear, 2000)
  assert.equal(car.fuelPerYear, 0)
  close(chargingCost(45, defaultCostAssumptions, 1.5), 75)
  close(calculate('纯电', 100000, { chargeLossRatio: 0 }).energyPerYear, 1800)
  close(calculate('纯电', 100000, { chargeLossRatio: 0.5 }).energyPerYear, 3600)
})

test('插混与增程按纯电里程分摊，0% 和 100% 分别等于燃油和纯电', () => {
  for (const type of ['插混', '增程'] as const) {
    const car = calculate(type, 100000)
    close(car.electricPerYear, 1500)
    close(car.fuelPerYear, 1200)
    close(car.energyTotal, 13500)
    close(calculate(type, 100000, { hybridElectricRatio: 0 }).energyPerYear, 4800)
    close(calculate(type, 100000, { hybridElectricRatio: 1 }).energyPerYear, 2000)
  }
  for (const type of ['燃油', '轻混'] as const) {
    const car = calculate(type, 100000)
    assert.equal(car.electricPerYear, 0)
    close(car.fuelPerYear, 4800)
  }
})

test('落地含首年保险，曲线末值、年均、每公里金额一致', () => {
  const car = calculate('纯电', 100000)
  const expected = 100000 + 10000 + 4 * 5500 + 5 * (800 + 1200 + 1000) + 15000 - 40000
  close(car.total, expected)
  close(car.yearly[4].cumulative, expected)
  close(car.perYear, expected / 5)
  close(car.perKm, expected / 50000)
  assert.equal(calculate('纯电', 100000, { annualKm: 0 }).perKm, null)
})

test('残值按百分点调整，截断至 0–100%，缺失时使用默认值，非五年按比例折旧', () => {
  close(calculate('纯电', 100000, { residualScenario: 'pessimistic', residualDown: 7 }).residualValue, 33000)
  close(calculate('纯电', 100000, { residualScenario: 'optimistic', residualUp: 15 }).residualValue, 55000)
  close(calculate('纯电', 100000, { residualScenario: 'optimistic', residualUp: 80 }).residualValue, 100000)
  close(calculate('纯电', 100000, { residualScenario: 'pessimistic', residualDown: 80 }).residualValue, 0)
  close(calculate('纯电', 100000, { residualRate: 50 }, null).residualValue, 50000)
  close(calculate('纯电', 100000, { years: 10 }).residualValue, 16000)
})

test('打平时机会成本、残值同步变化，反代目标落地价后成本相同', () => {
  const car = calculate('纯电', 120000)
  const rival = calculate('插混', 100000)
  const result = breakEvenLanding(car, rival)
  assert.equal(result.status, 'reduce')
  close(result.gap, 11500)
  close(result.reduction, 11500 / 0.75)
  close(calculate('纯电', result.target).total, rival.total!)
  assert.equal(breakEvenLanding(rival, car).status, 'already')
  assert.equal(breakEvenLanding(car, car).status, 'already')
})

test('零落地价临界点、成本对落地价不敏感、即使免费也无法打平', () => {
  const free = calculate('纯电', 0)
  const exact = breakEvenLanding(calculate('纯电', 100000), free)
  assert.equal(exact.status, 'reduce')
  close(exact.target, 0)
  assert.equal(breakEvenLanding(calculate('燃油', 100000), free).status, 'unreachable')
  const fixed = calculate('燃油', 100000, { opportunityRate: 0 }, 100)
  assert.equal(fixed.landingFactor, 0)
  assert.equal(breakEvenLanding(fixed, free).status, 'unreachable')
})

test('缺报价仍能算能源费，未知能源类型不当成纯电或零成本', () => {
  const noQuote = calculate('纯电', null)
  const unknown = calculate('待确认', 120000)
  close(noQuote.energyPerYear, 2000)
  assert.equal(unknown.energyPerYear, null)
  for (const car of [noQuote, unknown]) {
    assert.equal(car.total, null)
    assert.deepEqual(car.yearly, [])
    assert.equal(breakEvenLanding(car, calculate('纯电', 120000)).status, 'missing')
    assert.equal(breakEvenLanding(calculate('纯电', 120000), car).status, 'missing')
  }
})
