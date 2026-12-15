import type { CostAssumptions, CostResult, Vehicle, VehiclePriceInfo } from '@/types'
import { clamp, isNum } from '@/lib/format'

export function blendedPrice(a: CostAssumptions): number {
  return a.homeChargeRatio * a.homePrice + (1 - a.homeChargeRatio) * a.publicPrice
}

/** 电池侧所需能量 → 电表侧付费电量，损耗率以电表侧电量为分母。 */
export function chargingCost(batteryKwh: number, a: CostAssumptions, price = blendedPrice(a)): number {
  return (batteryKwh / (1 - clamp(a.chargeLossRatio, 0, 0.5))) * price
}

export function energyCostPerKm(consumption: number, assumptions: CostAssumptions): number {
  return chargingCost(consumption / 100, assumptions)
}

function electricShare(type: Vehicle['energyType'], a: CostAssumptions): number | null {
  switch (type) {
    case '纯电': return 1
    case '插混':
    case '增程': return clamp(a.hybridElectricRatio, 0, 1)
    case '燃油':
    case '轻混': return 0
    default: return null
  }
}

export function computeCost(
  vehicle: Vehicle,
  priceInfo: VehiclePriceInfo,
  assumptions: CostAssumptions,
): CostResult {
  const years = Math.max(1, Math.round(assumptions.years))
  const annualKm = Math.max(0, assumptions.annualKm)
  const purchase = priceInfo.breakdown.landing
  const share = electricShare(vehicle.energyType, assumptions)
  const configured = vehicle.specs.powertrain.consumption
  const consumption = isNum(configured) && configured > 0 ? configured : assumptions.defaultConsumption
  const consumptionEstimated = share !== null && share > 0 && consumption !== configured
  const electricPerYear = share === null ? null : annualKm * share * energyCostPerKm(consumption, assumptions)
  const fuelPerYear = share === null ? null : annualKm * (1 - share) / 100 * assumptions.fuelConsumption * assumptions.fuelPrice
  const energyPerYear = electricPerYear === null || fuelPerYear === null ? null : electricPerYear + fuelPerYear
  const energyTotal = energyPerYear === null ? null : energyPerYear * years
  const insuranceTotal = (years - 1) * assumptions.insuranceAnnual
  const maintenanceTotal = years * assumptions.maintenanceAnnual
  const tiresTotal = years * assumptions.tiresAnnual
  const repairTotal = years * assumptions.repairAnnual
  const opportunityRatio = (assumptions.opportunityRate / 100) * years
  const opportunityCost = (purchase ?? 0) * opportunityRatio
  const neutral = vehicle.specs.basic.residualRate ?? assumptions.residualRate
  const offset = { pessimistic: -assumptions.residualDown, neutral: 0, optimistic: assumptions.residualUp }
  const fiveYearRatio = clamp(neutral + offset[assumptions.residualScenario], 0, 100) / 100
  // 假设每年按固定比例折旧，5 年时严格等于配置值。
  const residualRatio = fiveYearRatio ** (years / 5)
  const residualValue = (purchase ?? 0) * residualRatio
  const landingFactor = 1 + opportunityRatio - residualRatio

  const missing: string[] = []
  if (purchase === null) missing.push('落地价待核实')
  if (share === null) missing.push('能源类型待确认')
  if (consumptionEstimated) missing.push('车型电耗缺失，暂用默认值')
  if (share !== null && share < 1) missing.push('油耗使用全局假设')
  if (vehicle.specs.basic.residualRate === null) missing.push('残值率使用全局假设')
  if (priceInfo.quote === null) missing.push('尚无报价记录')

  const total = purchase === null || energyTotal === null ? null
    : purchase + energyTotal + insuranceTotal + maintenanceTotal + tiresTotal + repairTotal + opportunityCost - residualValue
  const yearly: CostResult['yearly'] = []
  if (purchase !== null && energyPerYear !== null) {
    let cumulative = purchase
    for (let year = 1; year <= years; year += 1) {
      const other = assumptions.maintenanceAnnual + assumptions.tiresAnnual + assumptions.repairAnnual +
        (year > 1 ? assumptions.insuranceAnnual : 0) + opportunityCost / years
      cumulative += energyPerYear + other
      if (year === years) cumulative -= residualValue
      yearly.push({ year, cumulative, energy: energyPerYear, other })
    }
  }

  return {
    purchase, electricPerYear, fuelPerYear, energyPerYear, energyTotal,
    insuranceTotal, maintenanceTotal, tiresTotal, repairTotal, opportunityCost,
    residualRate: residualRatio * 100, residualValue, landingFactor, total,
    perKm: total === null || annualKm === 0 ? null : total / (annualKm * years),
    perYear: total === null ? null : total / years,
    missing, consumption, consumptionEstimated, yearly,
  }
}

/** 固定对手总成本，只调整本车落地价，残值、资金机会成本随之变化。 */
export function breakEvenLanding(car: CostResult, rival: CostResult) {
  if (car.total === null || car.purchase === null || rival.total === null) return { status: 'missing' } as const
  const gap = car.total - rival.total
  if (gap <= 0) return { status: 'already', gap } as const
  if (car.landingFactor <= 0 || gap > car.purchase * car.landingFactor + 1e-8) {
    return { status: 'unreachable', gap } as const
  }
  const reduction = Math.min(car.purchase, gap / car.landingFactor)
  return { status: 'reduce', gap, reduction, target: car.purchase - reduction } as const
}

export function describeCostAssumptions(assumptions: CostAssumptions): string {
  return [
    `持有 ${assumptions.years} 年`,
    `年行驶 ${assumptions.annualKm.toLocaleString('zh-CN')} km`,
    `家充 ${Math.round(assumptions.homeChargeRatio * 100)}% / 公共 ${Math.round((1 - assumptions.homeChargeRatio) * 100)}%`,
    `电价 ${assumptions.homePrice} / ${assumptions.publicPrice} 元/kWh`,
    `充电损耗 ${Math.round(assumptions.chargeLossRatio * 100)}%`,
    `插混/增程纯电里程 ${Math.round(assumptions.hybridElectricRatio * 100)}%`,
    `油耗 ${assumptions.fuelConsumption} L/100km，油价 ${assumptions.fuelPrice} 元/L`,
    `默认 5 年中性残值率 ${assumptions.residualRate}%`,
    `机会成本 ${assumptions.opportunityRate}%/年`,
  ].join(' · ')
}

export function isCostComplete(result: CostResult): boolean {
  return isNum(result.total)
}
