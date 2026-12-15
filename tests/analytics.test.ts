import assert from 'node:assert/strict'
import test from 'node:test'
import { compareKeyCandidates, groupedGaps, landingRange, overviewCandidates, priceMovements, staleQuoteDays } from '@/lib/analytics'
import { blankQuote, blankVehicle, defaultScoring, defaultSettings } from '@/lib/defaults'
import { buildPriceMap } from '@/lib/price'
import { computeAllScores } from '@/lib/score'
import { computeCost } from '@/lib/cost'

test('候选按分数排序，淘汰、已购买和明确未通过者不参与，待核实者保留', () => {
  const settings = defaultSettings()
  const cars = ['archived', 'bought', 'failed', 'pending', 'best', 'unrated'].map((id, index) => {
    const car = blankVehicle({ id, model: id, keyCandidate: true })
    car.manualScores.price = [10, 10, 10, 7, 9, null][index]
    car.specs.powertrain.cltcRange = id === 'failed' ? 100 : id === 'pending' ? null : 700
    return car
  })
  cars[0].focusStatus = '暂时淘汰'
  cars[1].focusStatus = '已购买'
  const quotes = cars.map((v, i) => blankQuote(v.id, { guidePrice: 100000 + i * 1000, taxOverride: 0, plateFee: 0, insurance: 0 }))
  const { filters, scores } = computeAllScores(cars, quotes, settings, defaultScoring())
  const { active, archived, ranked, eligible, keyCandidates } = overviewCandidates(cars, filters, scores)
  assert.deepEqual(active.map((v) => v.id), ['failed', 'pending', 'best', 'unrated'])
  assert.deepEqual(archived.map((v) => v.id), ['archived', 'bought'])
  assert.deepEqual(ranked.map((v) => v.id), ['best', 'pending'])
  assert.deepEqual(keyCandidates.map((v) => v.id), ['best', 'pending', 'unrated'])
  const prices = buildPriceMap(cars, quotes, settings)
  assert.deepEqual(landingRange(prices, eligible), { min: 103000, max: 105000, count: 3 })
  assert.deepEqual(landingRange(prices, []), { min: null, max: null, count: 0 })
})

test('对比取前三，以首车为基准计算落地、续航及五年成本差，缺失值不作零', () => {
  const settings = defaultSettings()
  settings.cost.years = 2
  const cars = ['A', 'B', 'C', 'D'].map((id) => blankVehicle({ id, keyCandidate: true }))
  cars[0].specs.powertrain.cltcRange = 700
  cars[1].specs.powertrain.cltcRange = 725
  const prices = buildPriceMap(cars, [
    blankQuote('A', { guidePrice: 160000, taxOverride: 0 }),
    blankQuote('B', { guidePrice: 150000, taxOverride: 0 }),
  ], settings)
  const rows = compareKeyCandidates(cars, prices, settings)
  assert.deepEqual(rows.map((row) => row.vehicle.id), ['A', 'B', 'C'])
  assert.equal(rows[1].delta.landing, -10000)
  assert.equal(rows[1].delta.range, 25)
  const totals = cars.slice(0, 2).map((car) => computeCost(car, prices[car.id], { ...settings.cost, years: 5 }).total!)
  assert.ok(totals.every(Number.isFinite))
  assert.equal(rows[1].delta.cost, totals[1] - totals[0])
  assert.equal(settings.cost.years, 2)
  assert.deepEqual(rows[2].delta, { landing: null, range: null, cost: null })
  assert.deepEqual(compareKeyCandidates([cars[2], cars[0]], prices, settings)[1].delta, rows[2].delta)
  assert.deepEqual(compareKeyCandidates([], prices, settings), [])
})

test('超过 40 项仍逐车展示全部缺口，重点在前，归档单列', () => {
  const settings = defaultSettings()
  const cars = Array.from({ length: 7 }, (_, i) => blankVehicle({ id: String(i) }))
  cars[6].focusStatus = '重点关注'
  cars[1].focusStatus = '暂时淘汰'
  const { active, archived } = overviewCandidates(cars, {}, {})
  const { groups, count } = groupedGaps(active, settings)
  assert.ok(count > 40)
  assert.equal(groups.length, 6)
  assert.equal(groups[0].vehicle.id, '6')
  assert.ok(groups.every((group) => group.gaps.length > 8))
  assert.equal(count, groups.reduce((total, group) => total + group.gaps.length, 0))
  assert.deepEqual(groupedGaps(archived, settings).groups.map((g) => g.vehicle.id), ['1'])
})

test('降价按相邻报价计算，过期提醒只看最新报价，超过阈值才提醒', (t) => {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-14T12:00:00+08:00'))
  const cars = [blankVehicle({ id: 'A' }), blankVehicle({ id: 'B' })]
  const quotes = [
    blankQuote('A', { date: '2026-12-04', guidePrice: 145000, taxOverride: 0 }),
    blankQuote('A', { date: '2026-10-01', guidePrice: 150000, taxOverride: 0 }),
  ]
  const settings = defaultSettings()
  const prices = buildPriceMap(cars, quotes, settings)
  assert.equal(priceMovements(cars, quotes, settings)[0].delta, -5000)
  assert.equal(staleQuoteDays(prices.A, 10), null)
  assert.equal(staleQuoteDays(prices.A, 9), 10)
  assert.equal(staleQuoteDays(prices.B, 9), null)
})
