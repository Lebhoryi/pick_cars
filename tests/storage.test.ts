import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seedData } from '@/data/seed'
import { defaultData, STORAGE_KEY } from '@/lib/defaults'
import { BACKUP_KEY, loadData, mergeData, parseImport, saveData } from '@/lib/storage'

function local(data: unknown, denyBackup = false) {
  const map = new Map([[STORAGE_KEY, JSON.stringify(data)]])
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => map.get(key) ?? null,
    setItem(key: string, value: string) {
      if (denyBackup && key !== STORAGE_KEY) throw new Error('quota')
      map.set(key, value)
    },
  } })
  return map
}

test('清空后刷新仍为空，不恢复示例车或销量', () => {
  local({ ...defaultData(), version: 1 })
  const { data } = loadData()
  assert.equal(data.vehicles.length, 0)
  assert.equal(data.sales.length, 0)
})

test('升级只填缺失尺寸并带来源，保留关注状态、手动销量、评分与删除操作', () => {
  const old = structuredClone(seedData())
  old.version = 1
  old.vehicles = old.vehicles.filter(v => v.id !== 'v_c10')
  old.quotes = old.quotes.filter(q => q.vehicleId !== 'v_c10')
  old.reviews = old.reviews.filter(r => r.vehicleId !== 'v_c10')
  old.vehicles.find(v => v.id === 'v_t7')!.focusStatus = '重点关注'
  const q = old.vehicles.find(v => v.id === 'v_q06')!
  q.specs.body.length = null
  delete q.provenance['body.length']
  q.specs.body.width = 1988
  q.manualScores.price = 1
  q.sources = []
  old.sales = old.sales.filter(s => s.vehicleId === q.id && s.month < '2026-11')
  old.sales[0].sourceLabel = '盖世汽车 · 手录'
  old.sales[0].units = 42
  const store = local(old)
  const loaded = loadData()
  const { data } = loaded
  assert.equal(data.version, 3)
  assert.equal(data.vehicles.length, 10)
  assert.equal(data.vehicles.find(v => v.id === 'v_t7')!.focusStatus, '重点关注')
  const updated = data.vehicles.find(v => v.id === q.id)!
  assert.equal(updated.specs.body.length, 4837)
  assert.equal(updated.specs.body.width, 1988)
  assert.equal(updated.manualScores.price, 1)
  assert.ok(updated.sources.some(s => s.id === updated.provenance['body.length'].sourceId))
  assert.ok(data.sales.some(s => s.units === 42))
  assert.ok(data.sales.some(s => s.vehicleId === q.id && s.month === '2026-11'))
  assert.ok(saveData(data, loaded).ok)
  assert.ok([...store].some(([key, text]) => key !== STORAGE_KEY && text === JSON.stringify(old)))
  updated.specs.body.length = null
  data.sales = []
  local(data)
  const again = loadData().data
  assert.equal(again.vehicles.find(v => v.id === q.id)!.specs.body.length, null)
  assert.equal(again.sales.length, 0)
})

test('备份空间不足或原文已变时，保留存储内容', () => {
  const original = { ...defaultData(), version: 1 }
  const store = local(original, true)
  const loaded = loadData()
  assert.equal(saveData(loaded.data, loaded).ok, false)
  assert.equal(store.get(STORAGE_KEY), JSON.stringify(original))
  const other = local(seedData())
  const stale = loadData()
  other.set(STORAGE_KEY, 'newer')
  assert.equal(saveData(stale.data, stale).ok, false)
  assert.equal(other.get(STORAGE_KEY), 'newer')
})

test('不自动覆盖损坏的记录或更高版本，导入限制 6 个唯一对比项', () => {
  for (const bad of [null, { ...seedData(), version: 99 }, { ...seedData(), sales: {} },
    { vehicles: [{ id: 'car', notes: '私人笔记' }] }]) {
    const map = local(bad)
    const loaded = loadData()
    assert.equal(saveData(loaded.data, loaded).ok, false)
    assert.equal(map.get(STORAGE_KEY), JSON.stringify(bad))
  }
  const ids = seedData().vehicles.map(v => v.id)
  const parsed = parseImport(JSON.stringify({ ...seedData(), compareIds: [ids[0], ...ids] }))
  assert.deepEqual(parsed.data?.compareIds, ids.slice(0, 6))
})

test('月度更新不覆盖原始备份，旧文件补出的月份不覆盖本地实录', () => {
  const current = structuredClone(seedData())
  const old = { ...current, version: 1, sales: current.sales.filter(s => s.month < '2026-11') }
  const imported = parseImport(JSON.stringify(old))
  assert.ok(imported.data!.sales.some(s => s.vehicleId === 'v_lynk08' && s.month === '2026-11'))
  const target = current.sales.find(s => s.vehicleId === 'v_q06' && s.month === '2026-11')!
  target.units = 42
  const merged = mergeData(current, imported.data!, imported.addedSales)
  assert.equal(merged.sales.find(s => s.id === target.id)?.units, 42)
  const store = local({ ...old, version: 2, seedSalesThrough: '2026-10' })
  store.set(BACKUP_KEY, 'original')
  const base = loadData()
  assert.equal(base.needsSave, true)
  assert.ok(saveData(base.data, base).ok)
  assert.equal(store.get(BACKUP_KEY), 'original')
})

test('v2 用户一次性获得唐EV、海狮08车型和报价；个人数据保留，删车后不再复活', () => {
  const previous = structuredClone(seedData())
  previous.version = 2
  previous.vehicles = previous.vehicles.filter(v => !['v_tang3ev', 'v_haishi08ev'].includes(v.id))
  previous.quotes = previous.quotes.filter(q => !['v_tang3ev', 'v_haishi08ev'].includes(q.vehicleId))
  previous.compareIds = ['v_s07', 'v_q06', 'v_seal06']
  previous.vehicles.find(v => v.id === 'v_q06')!.focusStatus = '已购买'
  previous.vehicles.find(v => v.id === 'v_q06')!.notes = '旧用户私人笔记'
  previous.vehicles.find(v => v.id === 'v_q06')!.manualScores.price = 3.5
  const store = local(previous)
  const loaded = loadData()
  const next = loaded.data
  assert.equal(next.version, 3)
  assert.equal(next.vehicles.length, 11)
  assert.deepEqual(next.compareIds, previous.compareIds)
  const q06 = next.vehicles.find(v => v.id === 'v_q06')!
  assert.equal(q06.focusStatus, '已购买')
  assert.equal(q06.notes, '旧用户私人笔记')
  assert.equal(q06.manualScores.price, 3.5)
  for (const [id, model, trim, price, range, sourceId] of [
    ['v_tang3ev', '第三代唐 EV', '850KM 后驱激光旗舰型', 219900, 850, 'src_tang3_launch'],
    ['v_haishi08ev', '海狮08 EV', '900KM 后驱尊荣型（5座）', 239900, 900, 'src_haishi08_hangzhou_listing'],
  ] as const) {
    const vehicle = next.vehicles.find(v => v.id === id)!
    assert.equal(vehicle.model, model)
    assert.equal(vehicle.trim, trim)
    assert.equal(vehicle.focusStatus, '观察中')
    assert.equal(vehicle.keyCandidate, false)
    assert.equal(vehicle.specs.powertrain.cltcRange, range)
    assert.ok(Object.values(vehicle.manualScores).every(score => score === null))
    assert.ok(vehicle.sources.some(source => source.id === sourceId))
    const quote = next.quotes.find(q => q.vehicleId === id)!
    assert.equal(quote.guidePrice, price)
    assert.equal(quote.cashDiscount, 0)
    assert.equal(quote.tradeInSubsidy, 0)
    assert.equal(quote.includeTradeIn, false)
  }
  assert.ok(next.quotes.find(q => q.vehicleId === 'v_haishi08ev')!.conditions.includes('无置换'))
  assert.ok(next.quotes.find(q => q.vehicleId === 'v_haishi08ev')!.note.includes('1–2 万元'))
  assert.ok(saveData(next, loaded).ok)
  assert.ok(store.has(BACKUP_KEY))

  const saved = structuredClone(next)
  saved.vehicles = saved.vehicles.filter(v => v.id !== 'v_tang3ev')
  saved.quotes = saved.quotes.filter(q => q.vehicleId !== 'v_tang3ev')
  local(saved)
  assert.ok(!loadData().data.vehicles.some(v => v.id === 'v_tang3ev'))
  assert.ok(loadData().data.vehicles.some(v => v.id === 'v_haishi08ev'))
})
