import type {
  AppData,
  AppSettings,
  PriceQuote,
  Provenance,
  RankSnapshot,
  ReviewRecord,
  SalesRecord,
  ScoringState,
  SourceRef,
  Vehicle,
  VehicleSpecs,
} from '@/types'
import {
  FOCUS_STATUSES,
  REVIEW_CHANNELS,
  REVIEW_STANCES,
  SALES_SCOPES,
  SCORE_DIM_IDS,
  SOURCE_KINDS,
  TAX_POLICY_MODES,
  VERIFICATION_LEVELS,
} from '@/types'
import {
  ACCENTS,
  APP_VERSION,
  STORAGE_KEY,
  blankQuote,
  blankSpecs,
  blankVehicle,
  defaultScoring,
  defaultSettings,
  todayISO,
  uid,
} from '@/lib/defaults'
import { ALL_SPEC_FIELDS } from '@/data/specSchema'
import { seedData, SEED_SALES_THROUGH } from '@/data/seed'
import { clamp, isNum, toNumberOrNull } from '@/lib/format'
import { normalizeMonth } from '@/lib/sales'

type Rec = Record<string, unknown>

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function boolOrNull(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

function numOrNull(value: unknown): number | null {
  return toNumberOrNull(value)
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim())
}

function normalizeSources(value: unknown): SourceRef[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(isRecord)
    .map((raw) => ({
      id: str(raw.id) || uid('src'),
      label: str(raw.label) || '未命名来源',
      url: str(raw.url),
      kind: oneOf(raw.kind, SOURCE_KINDS, 'media'),
      date: str(raw.date) || undefined,
      publisher: str(raw.publisher) || undefined,
      note: str(raw.note) || undefined,
    }))
    .filter((s) => s.label !== '未命名来源' || s.url !== '')
}

function normalizeProvenance(value: unknown): Record<string, Provenance> {
  if (!isRecord(value)) return {}
  const out: Record<string, Provenance> = {}
  for (const [key, raw] of Object.entries(value)) {
    if (!isRecord(raw)) continue
    out[key] = {
      status: oneOf(raw.status, VERIFICATION_LEVELS, '待核实'),
      sourceId: str(raw.sourceId) || undefined,
      url: str(raw.url) || undefined,
      checkedAt: str(raw.checkedAt) || undefined,
      note: str(raw.note) || undefined,
      condition: str(raw.condition) || undefined,
    }
  }
  return out
}

function normalizeSpecs(value: unknown, warnings: string[], vehicleName: string): VehicleSpecs {
  const specs = blankSpecs()
  if (!isRecord(value)) {
    warnings.push(`${vehicleName}：缺少参数对象，已用空参数初始化`)
    return specs
  }
  for (const { path, field } of ALL_SPEC_FIELDS) {
    const [group, key] = path.split('.')
    const groupRaw = value[group]
    if (!isRecord(groupRaw)) continue
    const raw = groupRaw[key]
    if (raw === undefined) continue
    const target = (specs as unknown as Record<string, Record<string, unknown>>)[group]
    if (field.type === 'number') target[key] = numOrNull(raw)
    else if (field.type === 'boolean') target[key] = boolOrNull(raw)
    else if (field.type === 'select') {
      const text = str(raw)
      if (text && field.options && !field.options.includes(text)) {
        warnings.push(`${vehicleName}：${field.label}「${text}」不在预设选项内，已保留`)
      }
      target[key] = text
    } else target[key] = str(raw)
  }
  return specs
}

function normalizeManualScores(value: unknown): Vehicle['manualScores'] {
  const out = blankVehicle().manualScores
  if (!isRecord(value)) return out
  for (const id of SCORE_DIM_IDS) {
    const n = numOrNull(value[id])
    out[id] = n === null ? null : clamp(Math.round(n * 10) / 10, 0, 10)
  }
  return out
}

export function normalizeVehicle(raw: unknown, index: number, warnings: string[]): Vehicle | null {
  if (!isRecord(raw)) {
    warnings.push(`第 ${index + 1} 个车型不是对象，已跳过`)
    return null
  }
  const brand = str(raw.brand).trim()
  const model = str(raw.model).trim()
  if (!brand && !model) {
    warnings.push(`第 ${index + 1} 个车型缺少品牌/车型名，已跳过`)
    return null
  }
  const vehicle = blankVehicle()
  const name = [brand, model, str(raw.trim)].filter(Boolean).join(' ')
  const specs = normalizeSpecs(raw.specs, warnings, name || `第 ${index + 1} 个车型`)

  return {
    ...vehicle,
    id: str(raw.id) || uid('veh'),
    brand,
    model,
    year: str(raw.year, '待确认') || '待确认',
    trim: str(raw.trim),
    bodyType: oneOf(raw.bodyType, ['SUV', '轿车', '轿跑SUV', 'MPV', '其他', '待确认'] as const, '待确认'),
    energyType: oneOf(raw.energyType, ['纯电', '增程', '插混', '轻混', '燃油', '待确认'] as const, '待确认'),
    driveType: str(raw.driveType),
    focusStatus: oneOf(raw.focusStatus, FOCUS_STATUSES, '观察中'),
    keyCandidate: raw.keyCandidate === true,
    accent: /^#[0-9a-fA-F]{6}$/.test(str(raw.accent)) ? str(raw.accent) : ACCENTS[index % ACCENTS.length],
    coverImage: typeof raw.coverImage === 'string' && raw.coverImage.length > 0 ? raw.coverImage : undefined,
    coverWide: typeof raw.coverWide === 'string' && raw.coverWide.length > 0 ? raw.coverWide : undefined,
    imageCredit: str(raw.imageCredit) || undefined,
    followedAt: str(raw.followedAt) || todayISO(),
    reason: str(raw.reason),
    notes: str(raw.notes),
    pros: stringArray(raw.pros),
    cons: stringArray(raw.cons),
    testDrive: str(raw.testDrive),
    eliminateReason: str(raw.eliminateReason),
    tags: stringArray(raw.tags),
    specs,
    provenance: normalizeProvenance(raw.provenance),
    sources: normalizeSources(raw.sources),
    optionPackages: Array.isArray(raw.optionPackages)
      ? raw.optionPackages.filter(isRecord).map((pkg) => ({
          id: str(pkg.id) || uid('opt'),
          name: str(pkg.name) || '未命名选装包',
          price: numOrNull(pkg.price),
          kind: oneOf(pkg.kind, ['智驾', '舒适', '外观', '其他'] as const, '其他'),
          includes: str(pkg.includes),
          required: pkg.required === true,
          note: str(pkg.note) || undefined,
        }))
      : [],
    manualScores: normalizeManualScores(raw.manualScores),
    createdAt: str(raw.createdAt) || new Date().toISOString(),
    updatedAt: str(raw.updatedAt) || new Date().toISOString(),
  }
}

function normalizeQuote(raw: unknown, index: number, vehicleIds: Set<string>, warnings: string[]): PriceQuote | null {
  if (!isRecord(raw)) {
    warnings.push(`第 ${index + 1} 条报价不是对象，已跳过`)
    return null
  }
  const vehicleId = str(raw.vehicleId)
  if (!vehicleIds.has(vehicleId)) {
    warnings.push(`第 ${index + 1} 条报价引用了不存在的车型（${vehicleId || '空'}），已跳过`)
    return null
  }
  const base = blankQuote(vehicleId)
  return {
    ...base,
    id: str(raw.id) || uid('quote'),
    vehicleId,
    date: str(raw.date) || todayISO(),
    label: str(raw.label) || '导入报价',
    guidePrice: numOrNull(raw.guidePrice),
    officialPrice: numOrNull(raw.officialPrice),
    dealerPrice: numOrNull(raw.dealerPrice),
    limitedDiscount: numOrNull(raw.limitedDiscount),
    cashDiscount: numOrNull(raw.cashDiscount),
    conditionalDiscount: numOrNull(raw.conditionalDiscount),
    tradeInSubsidy: numOrNull(raw.tradeInSubsidy),
    optionTotal: numOrNull(raw.optionTotal),
    adasPack: numOrNull(raw.adasPack),
    insurance: numOrNull(raw.insurance),
    plateFee: numOrNull(raw.plateFee),
    otherFee: numOrNull(raw.otherFee),
    taxOverride: numOrNull(raw.taxOverride),
    includeConditional: raw.includeConditional === true,
    includeTradeIn: raw.includeTradeIn === true,
    status: oneOf(raw.status, VERIFICATION_LEVELS, '待核实'),
    sourceUrl: str(raw.sourceUrl),
    sourceLabel: str(raw.sourceLabel),
    conditions: str(raw.conditions),
    note: str(raw.note),
    createdAt: str(raw.createdAt) || new Date().toISOString(),
  }
}

function normalizeSales(
  raw: unknown,
  index: number,
  vehicleIds: Set<string>,
  warnings: string[],
): SalesRecord | null {
  if (!isRecord(raw)) {
    warnings.push(`第 ${index + 1} 条销量记录不是对象，已跳过`)
    return null
  }
  const vehicleId = str(raw.vehicleId)
  if (!vehicleIds.has(vehicleId)) {
    warnings.push(`第 ${index + 1} 条销量记录引用了不存在的车型（${vehicleId || '空'}），已跳过`)
    return null
  }
  const month = normalizeMonth(str(raw.month))
  if (!month) {
    warnings.push(`第 ${index + 1} 条销量记录的月份不是 YYYY-MM（${str(raw.month) || '空'}），已跳过`)
    return null
  }
  return {
    id: str(raw.id) || uid('sale'),
    vehicleId,
    month,
    units: numOrNull(raw.units),
    scope: oneOf(raw.scope, SALES_SCOPES, '待核实'),
    status: oneOf(raw.status, VERIFICATION_LEVELS, '待核实'),
    sourceUrl: str(raw.sourceUrl),
    sourceLabel: str(raw.sourceLabel),
    note: str(raw.note),
    createdAt: str(raw.createdAt) || new Date().toISOString(),
  }
}

/** 同一车型同一月份只保留一条（后写入的覆盖先写入的） */
function dedupeSales(records: SalesRecord[]): SalesRecord[] {
  const byKey = new Map<string, SalesRecord>()
  for (const record of records) byKey.set(`${record.vehicleId}|${record.month}`, record)
  return Array.from(byKey.values()).sort(
    (a, b) => a.vehicleId.localeCompare(b.vehicleId) || a.month.localeCompare(b.month),
  )
}

function normalizeReviews(
  raw: unknown,
  index: number,
  vehicleIds: Set<string>,
  warnings: string[],
): ReviewRecord | null {
  if (!isRecord(raw)) {
    warnings.push(`第 ${index + 1} 条车评不是对象，已跳过`)
    return null
  }
  const vehicleId = str(raw.vehicleId)
  if (!vehicleIds.has(vehicleId)) {
    warnings.push(`第 ${index + 1} 条车评引用了不存在的车型（${vehicleId || '空'}），已跳过`)
    return null
  }
  return {
    id: str(raw.id) || uid('rev'),
    vehicleId,
    channel: oneOf(raw.channel, REVIEW_CHANNELS, '超哥超车'),
    title: str(raw.title) || '未命名车评',
    url: str(raw.url),
    publishedAt: str(raw.publishedAt) || todayISO(),
    stance: oneOf(raw.stance, REVIEW_STANCES, '未表态'),
    summary: str(raw.summary),
    points: stringArray(raw.points),
    quotes: stringArray(raw.quotes),
    note: str(raw.note),
    status: oneOf(raw.status, VERIFICATION_LEVELS, '媒体'),
    createdAt: str(raw.createdAt) || new Date().toISOString(),
  }
}

function normalizeSettings(value: unknown): AppSettings {
  const d = defaultSettings()
  if (!isRecord(value)) return d
  const hard = isRecord(value.hardFilters) ? value.hardFilters : {}
  const cost = isRecord(value.cost) ? value.cost : {}
  const budgetMin = numOrNull(value.budgetMin)
  let budgetMax = numOrNull(value.budgetMax)
  if (budgetMin !== null && budgetMax !== null && budgetMax <= budgetMin) {
    budgetMax = budgetMin + 10000
  }
  return {
    ownerName: str(value.ownerName, d.ownerName) || d.ownerName,
    budgetMin: budgetMin !== null && budgetMin > 0 ? budgetMin : d.budgetMin,
    budgetMax: budgetMax !== null && budgetMax > 0 ? budgetMax : d.budgetMax,
    targetPurchaseDate: str(value.targetPurchaseDate) || d.targetPurchaseDate,
    purchaseCity: str(value.purchaseCity, d.purchaseCity) || d.purchaseCity,
    taxPolicy: oneOf(value.taxPolicy, TAX_POLICY_MODES, 'auto'),
    defaultInsurance: numOrNull(value.defaultInsurance) ?? d.defaultInsurance,
    defaultPlateFee: numOrNull(value.defaultPlateFee) ?? d.defaultPlateFee,
    staleDays: clamp(numOrNull(value.staleDays) ?? d.staleDays, 7, 365),
    hardFilters: {
      maxLanding: numOrNull(hard.maxLanding),
      minRange: numOrNull(hard.minRange),
      requireCityNoa: hard.requireCityNoa === true,
      requireLidar: hard.requireLidar === true,
      keyOnly: hard.keyOnly === true,
    },
    cost: {
      years: Math.round(clamp(numOrNull(cost.years) ?? d.cost.years, 1, 15)),
      chargeLossRatio: clamp(numOrNull(cost.chargeLossRatio) ?? d.cost.chargeLossRatio, 0, 0.5),
      hybridElectricRatio: clamp(numOrNull(cost.hybridElectricRatio) ?? d.cost.hybridElectricRatio, 0, 1),
      fuelPrice: clamp(numOrNull(cost.fuelPrice) ?? d.cost.fuelPrice, 0, 30),
      fuelConsumption: clamp(numOrNull(cost.fuelConsumption) ?? d.cost.fuelConsumption, 0, 50),
      residualDown: clamp(numOrNull(cost.residualDown) ?? d.cost.residualDown, 0, 100),
      residualUp: clamp(numOrNull(cost.residualUp) ?? d.cost.residualUp, 0, 100),
      residualScenario: oneOf(cost.residualScenario, ['pessimistic', 'neutral', 'optimistic'] as const, 'neutral'),
      annualKm: clamp(numOrNull(cost.annualKm) ?? d.cost.annualKm, 1000, 60000),
      homeChargeRatio: clamp(numOrNull(cost.homeChargeRatio) ?? d.cost.homeChargeRatio, 0, 1),
      homePrice: clamp(numOrNull(cost.homePrice) ?? d.cost.homePrice, 0, 5),
      publicPrice: clamp(numOrNull(cost.publicPrice) ?? d.cost.publicPrice, 0, 10),
      defaultConsumption: clamp(numOrNull(cost.defaultConsumption) ?? d.cost.defaultConsumption, 5, 40),
      insuranceAnnual: clamp(numOrNull(cost.insuranceAnnual) ?? d.cost.insuranceAnnual, 0, 50000),
      maintenanceAnnual: clamp(numOrNull(cost.maintenanceAnnual) ?? d.cost.maintenanceAnnual, 0, 50000),
      tiresAnnual: clamp(numOrNull(cost.tiresAnnual) ?? d.cost.tiresAnnual, 0, 50000),
      repairAnnual: clamp(numOrNull(cost.repairAnnual) ?? d.cost.repairAnnual, 0, 50000),
      residualRate: clamp(numOrNull(cost.residualRate) ?? d.cost.residualRate, 0, 100),
      opportunityRate: clamp(numOrNull(cost.opportunityRate) ?? d.cost.opportunityRate, 0, 20),
    },
  }
}

function normalizeSnapshot(raw: unknown, vehicleIds: Set<string>): RankSnapshot | null {
  if (!isRecord(raw) || !Array.isArray(raw.entries)) return null
  const entries = raw.entries
    .filter(isRecord)
    .map((entry) => ({
      vehicleId: str(entry.vehicleId),
      score: numOrNull(entry.score),
      rank: Math.max(1, Math.round(numOrNull(entry.rank) ?? 999)),
      coverage: clamp(numOrNull(entry.coverage) ?? 0, 0, 1),
      passesFilters: typeof entry.passesFilters === 'boolean' ? entry.passesFilters : null,
    }))
    .filter((entry) => vehicleIds.has(entry.vehicleId))
  if (entries.length === 0) return null
  return {
    id: str(raw.id) || uid('snap'),
    at: str(raw.at) || new Date().toISOString(),
    mode: raw.mode === 'auto' ? 'auto' : 'manual',
    entries,
  }
}

function normalizeScoring(value: unknown, vehicleIds: Set<string>): ScoringState {
  const d = defaultScoring()
  if (!isRecord(value)) return d
  const weights = { ...d.weights }
  if (isRecord(value.weights)) {
    for (const id of SCORE_DIM_IDS) {
      const n = numOrNull(value.weights[id])
      if (n !== null) weights[id] = clamp(n, 0, 100)
    }
  }
  return {
    // 自动评分模式已下线（排序只认个人手动分），老数据一律归到 manual
    mode: 'manual',
    weights,
    snapshots: Array.isArray(value.snapshots)
      ? value.snapshots
          .map((s) => normalizeSnapshot(s, vehicleIds))
          .filter((s): s is RankSnapshot => s !== null)
          .slice(-40)
      : [],
  }
}

export interface ValidationResult {
  upgraded?: boolean
  migrated?: boolean
  addedSales?: Set<SalesRecord>
  ok: boolean
  data?: AppData
  errors: string[]
  warnings: string[]
}

export function validateAndNormalize(raw: unknown): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isRecord(raw)) return { ok: false, errors: ['文件根节点必须是 JSON 对象。'], warnings }
  const version = numOrNull(raw.version) ?? 1
  if (version > APP_VERSION) return { ok: false, errors: ['数据来自更高版本，请升级应用后重试。'], warnings }

  const rawVehicles = raw.vehicles
  if (!Array.isArray(rawVehicles)) return { ok: false, errors: ['缺少 vehicles 数组。'], warnings }
  if (rawVehicles.length > 200) return { ok: false, errors: ['车型数量超过 200，疑似不是本应用的备份文件。'], warnings }

  const vehicles = rawVehicles
    .map((v, index) => normalizeVehicle(v, index, warnings))
    .filter((v): v is Vehicle => v !== null)
  const ids = new Set(vehicles.map((v) => v.id))
  if (ids.size !== vehicles.length) {
    errors.push('存在重复的车型 ID，已中止导入。')
  }

  const rawQuotes = Array.isArray(raw.quotes) ? raw.quotes : []
  const quotes = rawQuotes
    .map((q, index) => normalizeQuote(q, index, ids, warnings))
    .filter((q): q is PriceQuote => q !== null)

  const settings = normalizeSettings(raw.settings)
  const scoring = normalizeScoring(raw.scoring, ids)
  const rawSales = Array.isArray(raw.sales) ? raw.sales : []
  const sales = dedupeSales(
    rawSales
      .map((s, index) => normalizeSales(s, index, ids, warnings))
      .filter((s): s is SalesRecord => s !== null),
  )
  const rawReviews = Array.isArray(raw.reviews) ? raw.reviews : []
  const reviews = rawReviews
    .map((r, index) => normalizeReviews(r, index, ids, warnings))
    .filter((r): r is ReviewRecord => r !== null)
  const compareIds = Array.isArray(raw.compareIds)
    ? raw.compareIds.filter((id): id is string => typeof id === 'string' && ids.has(id))
    : []

  if (vehicles.length === 0 && warnings.length === 0) warnings.push('文件中没有车型数据。')
  if (errors.length > 0) return { ok: false, errors, warnings }

  return {
    ok: true,
    errors: [],
    warnings,
    data: {
      version,
      seedSalesThrough: normalizeMonth(str(raw.seedSalesThrough)) ?? undefined,
      vehicles,
      quotes,
      sales,
      reviews,
      settings,
      scoring,
      compareIds: [...new Set(compareIds)].slice(0, 6),
    },
  }
}

export function parseImport(text: string, local = false): ValidationResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['文件不是合法 JSON，请检查是否选择了本应用导出的 .json 文件。'], warnings: [] }
  }
  const parsed = validateAndNormalize(raw)
  if (!parsed.data || !isRecord(raw)) return parsed
  if (local) {
    const lost = (['vehicles', 'quotes', 'sales', 'reviews'] as const).some(key => {
      const rows = raw[key]
      return rows !== undefined && (!Array.isArray(rows) || rows.length !== parsed.data![key].length)
    })
    const invalid = ['settings', 'scoring'].some(key => raw[key] !== undefined && !isRecord(raw[key]))
    if (lost || invalid || (raw.compareIds !== undefined && !Array.isArray(raw.compareIds))) {
      return { ok: false, errors: ['本地数据有损坏或重复的记录，请下载原文后检查。'], warnings: parsed.warnings }
    }
  }
  const migrated = parsed.data.version < APP_VERSION
  const previousSales = new Set(parsed.data.sales)
  const data = upgrade(parsed.data)
  const addedSales = new Set(data.sales.filter(row => !previousSales.has(row)))
  return { ...parsed, data, upgraded: data !== parsed.data, migrated, addedSales }
}

/** 仅迁移原有车型。v1 未记录删除历史，无法确定的个人选择保持原样。 */
function upgrade(data: AppData): AppData {
  const legacy = data.version < 2
  if (data.version >= APP_VERSION && data.seedSalesThrough && data.seedSalesThrough >= SEED_SALES_THROUGH) return data
  const seed = seedData()
  const vehicles = [...data.vehicles]
  const quotes = [...data.quotes]
  // v2 users did not have these vehicle ids. Add them only during the v3 transition;
  // subsequent user deletion stays deleted, like all other user-managed vehicles.
  const addedIds = new Set<string>()
  if (data.version < 3 && data.vehicles.length > 0) {
    for (const id of ['v_tang3ev', 'v_haishi08ev']) {
      const template = seed.vehicles.find(vehicle => vehicle.id === id)
      if (!template || vehicles.some(vehicle => vehicle.id === id)) continue
      const alreadyManaged = vehicles.some(vehicle =>
        vehicle.brand === template.brand && vehicle.model === template.model &&
        vehicle.year === template.year && vehicle.trim === template.trim,
      )
      if (alreadyManaged) continue
      vehicles.push(structuredClone(template))
      addedIds.add(id)
    }
    quotes.push(...seed.quotes.filter(quote => addedIds.has(quote.vehicleId)).map(quote => structuredClone(quote)))
  }
  const matching = new Map(seed.vehicles.map(v => [v.id, v]))
  const eligible = new Set(vehicles.map(vehicle => vehicle.id))
  for (const vehicle of vehicles) {
    const template = matching.get(vehicle.id)
    if (!template || template.model !== vehicle.model || template.brand !== vehicle.brand) continue
    if (!legacy || !['v_s07', 'v_q06'].includes(vehicle.id) || template.trim !== vehicle.trim || template.year !== vehicle.year) continue
    for (const key of ['length', 'width', 'height', 'wheelbase'] as const) {
      const path = `body.${key}`
      const current = vehicle.specs.body
      const value = template.specs.body[key]
      const proof = template.provenance[path]
      if (current[key] != null || vehicle.provenance[path] || !proof || proof.status === '待核实' || value == null) continue
      const source = template.sources.find(s => s.id === proof.sourceId)
      if (!source) continue
      const existing = vehicle.sources.find(s => s.id === source.id)
      if (existing && existing.url !== source.url) continue
      if (!existing) vehicle.sources.push({ ...source })
      current[key] = value
      vehicle.provenance[path] = { ...proof }
    }
  }
  // 从未同步过的旧库只从各车已有月份向前追加，空列表视为主动清空。
  const latest = new Map<string, string>()
  const keys = new Set<string>()
  for (const row of data.sales) {
    keys.add(`${row.vehicleId}|${row.month}`)
    if ((latest.get(row.vehicleId) ?? '') < row.month) latest.set(row.vehicleId, row.month)
  }
  const lastMonth = [...latest.values()].sort().at(-1)
  const additions = seed.sales.filter(row => {
    const through = legacy ? latest.get(row.vehicleId) ?? lastMonth : data.seedSalesThrough
    return through && row.month > through && eligible.has(row.vehicleId) && !keys.has(`${row.vehicleId}|${row.month}`)
  })
  return {
    ...data,
    version: APP_VERSION,
    seedSalesThrough: SEED_SALES_THROUGH,
    vehicles,
    quotes,
    sales: dedupeSales([...data.sales, ...additions]),
  }
}

export const BACKUP_KEY = `${STORAGE_KEY}.before-v${APP_VERSION}`
export const CONFLICT_MESSAGE = '其他标签页已更新数据，本页暂停保存。请先导出本页 JSON，再刷新读取最新数据。'
export interface LoadResult {
  data: AppData
  source: 'storage' | 'seed' | 'recovered'
  original: string | null
  needsSave: boolean
  backup: boolean
  warning?: string
}

export function loadData(): LoadResult {
  let original: string | null = null
  try {
    original = localStorage.getItem(STORAGE_KEY)
    if (original === null) return { data: seedData(), source: 'seed', original, needsSave: true, backup: false }
    const parsed = parseImport(original, true)
    if (!parsed.ok || !parsed.data) throw new Error(parsed.errors[0])
    return { data: parsed.data, source: 'storage', original, needsSave: !!parsed.upgraded, backup: !!parsed.migrated }
  } catch (error) {
    const reason = error instanceof Error ? error.message : '读取失败'
    return { data: seedData(), source: 'recovered', original, needsSave: false, backup: false,
      warning: `本地数据无法读取，当前仅展示示例，暂停写入以保护原件。${reason}` }
  }
}

type SaveResult = { ok: true; bytes: number; text: string } | { ok: false; bytes: number; error?: string }

export function saveData(data: AppData, base: LoadResult): SaveResult {
  const text = JSON.stringify(data)
  const bytes = new Blob([text]).size
  if (base.source === 'recovered') return { ok: false, error: base.warning, bytes }
  try {
    if (localStorage.getItem(STORAGE_KEY) !== base.original) return { ok: false, error: CONFLICT_MESSAGE, bytes }
    if (base.backup && base.original !== null && localStorage.getItem(BACKUP_KEY) === null) {
      try {
        localStorage.setItem(BACKUP_KEY, base.original)
      } catch {
        return { ok: false, bytes, error: '升级前备份失败，原数据未改动。请导出 JSON 并释放浏览器存储空间。' }
      }
    }
    if (localStorage.getItem(STORAGE_KEY) !== base.original) return { ok: false, error: CONFLICT_MESSAGE, bytes }
    localStorage.setItem(STORAGE_KEY, text)
    return { ok: true, bytes, text }
  } catch (error) {
    return { ok: false, bytes, error: error instanceof Error && error.name === 'QuotaExceededError'
      ? '本地存储空间不足，请压缩封面图或清理旧数据后重试。' : '写入本地存储失败。' }
  }
}

export function serializeData(data: AppData): string {
  return JSON.stringify(
    {
      ...data,
      meta: {
        app: 'CARFLEET',
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
      },
    },
    null,
    2,
  )
}

export function mergeData(current: AppData, incoming: AppData, addedSales?: Set<SalesRecord>): AppData {
  const byId = new Map(current.vehicles.map((v) => [v.id, v]))
  for (const vehicle of incoming.vehicles) byId.set(vehicle.id, vehicle)
  const vehicles = Array.from(byId.values())
  const validIds = new Set(vehicles.map((v) => v.id))
  const quoteById = new Map(current.quotes.filter((q) => validIds.has(q.vehicleId)).map((q) => [q.id, q]))
  for (const quote of incoming.quotes) if (validIds.has(quote.vehicleId)) quoteById.set(quote.id, quote)
  const salesByKey = new Map(
    current.sales.filter((s) => validIds.has(s.vehicleId)).map((s) => [`${s.vehicleId}|${s.month}`, s]),
  )
  for (const record of incoming.sales) {
    const key = `${record.vehicleId}|${record.month}`
    if (addedSales?.has(record) && salesByKey.has(key)) continue
    if (validIds.has(record.vehicleId)) salesByKey.set(key, record)
  }
  const reviewById = new Map(
    current.reviews.filter((r) => validIds.has(r.vehicleId)).map((r) => [r.id, r]),
  )
  for (const review of incoming.reviews) if (validIds.has(review.vehicleId)) reviewById.set(review.id, review)
  return {
    version: APP_VERSION,
    seedSalesThrough: SEED_SALES_THROUGH,
    vehicles,
    quotes: Array.from(quoteById.values()),
    sales: dedupeSales(Array.from(salesByKey.values())),
    reviews: Array.from(reviewById.values()),
    settings: incoming.settings,
    scoring: incoming.scoring,
    compareIds: Array.from(new Set([...current.compareIds, ...incoming.compareIds])).filter((id) => validIds.has(id)).slice(0, 6),
  }
}

export function readStoredText(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function storageUsage(): number {
  try {
    return new Blob([localStorage.getItem(STORAGE_KEY) ?? '', localStorage.getItem(BACKUP_KEY) ?? '']).size
  } catch {
    return 0
  }
}
