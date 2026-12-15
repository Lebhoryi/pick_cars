import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blankQuote, blankVehicle, defaultSettings, defaultScoring } from '@/lib/defaults'
import { calcPurchaseTax } from '@/lib/tax'
import { computeBreakdown } from '@/lib/price'
import { computeAutoScores, computeScore } from '@/lib/score'

test('自动税政按能源类型区分，全额税和手动覆盖优先级正确', () => {
  const q = { ...blankQuote('car'), guidePrice: 226000 }
  const settings = defaultSettings()
  assert.equal(Math.round(computeBreakdown(q, settings, '燃油').tax), 20000)
  assert.equal(Math.round(computeBreakdown(q, settings, '轻混').tax), 20000)
  assert.equal(Math.round(computeBreakdown(q, settings, '纯电').tax), 10000)
  assert.equal(computeBreakdown({ ...q, taxOverride: 500 }, settings, '燃油').tax, 500)
})

test('快充参考分仅采用 10%–80% 时间', () => {
  const v = blankVehicle()
  Object.assign(v.specs.powertrain, { cltcRange: 500, fastChargeTimeMin: 9, fastChargeSoc: '30–80%' })
  const ref = () => computeAutoScores([v], [], defaultSettings())[v.id].range
  assert.ok(ref().missing.includes('快充速度'))
  v.specs.powertrain.fastChargeSoc = '10–80%'
  assert.ok(!ref().missing.includes('快充速度'))
})

test('购置税跨年切换、减免上限和不含税换算', () => {
  assert.equal(calcPurchaseTax(452000, '2025-12-31').reduction, 30000)
  assert.equal(calcPurchaseTax(452000, '2026-01-01').reduction, 15000)
  assert.equal(Math.round(calcPurchaseTax(113000, '2027-12-31').tax), 5000)
  assert.equal(Math.round(calcPurchaseTax(113000, '2028-01-01').tax), 10000)
})

test('条件优惠按开关计入，置换补贴只扣一次，手填税优先', () => {
  const quote = { ...blankQuote('v'), dealerPrice: 160000, cashDiscount: 5000, conditionalDiscount: 3000,
    tradeInSubsidy: 10000, taxOverride: 6000, insurance: 4000, plateFee: 500 }
  assert.equal(computeBreakdown(quote, defaultSettings()).landing, 165500)
  const result = computeBreakdown({ ...quote, includeTradeIn: true, includeConditional: true }, defaultSettings())
  assert.equal(result.taxableBase, 152000)
  assert.equal(result.landing, 152500)
  assert.equal(computeBreakdown(null, defaultSettings()).landing, null)
})

test('缺分不按零分计入，已打 0 分仍参与归一化', () => {
  const v = blankVehicle()
  const weights = defaultScoring().weights
  assert.equal(computeScore(v, 'manual', weights).total, null)
  v.manualScores.price = 9
  assert.equal(computeScore(v, 'manual', weights).total, 9)
  v.manualScores.adas = 0
  const result = computeScore(v, 'manual', weights)
  assert.equal(result.total, Number((9 * weights.price / (weights.price + weights.adas)).toFixed(2)))
  assert.ok(result.coverage < 1)
})
