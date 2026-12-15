import type { Vehicle, CostAssumptions } from '@/types'
import { chargingCost } from '@/lib/cost'

export const defaultFactors = { 城市: 85, 高速: 70, 冬季: 60 }

export function estimateRange(cltc: number | null, percent: number) {
  return cltc !== null && cltc > 0 ? Math.round(cltc * percent / 100) : null
}

export function chargeMinutes(vehicle: Vehicle) {
  const { fastChargeSoc, fastChargeTimeMin } = vehicle.specs.powertrain
  const exact = /^\s*(?:SOC\s*)?10\s*[%％]?\s*[-–—~～至]\s*80\s*[%％]\s*$/i.test(fastChargeSoc)
  return ['纯电', '插混', '增程'].includes(vehicle.energyType) && exact && fastChargeTimeMin !== null && fastChargeTimeMin > 0 ? fastChargeTimeMin : null
}

export function chargeWindow(vehicle: Vehicle, assumptions: CostAssumptions) {
  const { batteryKwh } = vehicle.specs.powertrain
  const plugIn = ['纯电', '插混', '增程'].includes(vehicle.energyType)
  return {
    minutes: chargeMinutes(vehicle),
    cost: plugIn && batteryKwh !== null && batteryKwh > 0
      ? chargingCost(batteryKwh * 0.7, assumptions, assumptions.publicPrice) : null,
  }
}
