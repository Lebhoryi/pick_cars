import { useState } from 'react'
import type { CostResult, Vehicle } from '@/types'
import { breakEvenLanding } from '@/lib/cost'
import { formatYuan } from '@/lib/format'
import { fullVehicleName } from '@/lib/analytics'
import { SectionTitle } from '@/components/ui/primitives'

export function BreakEvenPanel({ vehicles, costs, years }: {
  vehicles: Vehicle[]
  costs: Record<string, CostResult>
  years: number
}) {
  const [targetId, setTargetId] = useState('')
  const [rivalId, setRivalId] = useState('')
  const priority = (v: Vehicle) => {
    if (v.focusStatus === '暂时淘汰' || v.focusStatus === '已购买') return 3
    if (costs[v.id].total === null) return 2
    return v.keyCandidate ? 0 : 1
  }
  const choices = [...vehicles].sort((a, b) => priority(a) - priority(b))
  const car = choices.find((v) => v.id === targetId) ?? choices[0]
  const others = choices.filter((v) => v.id !== car?.id)
  const rival = others.find((v) => v.id === rivalId) ?? others[0]
  if (!car || !rival) return null
  const result = breakEvenLanding(costs[car.id], costs[rival.id])
  return (
    <section className="panel p-4 sm:p-5">
      <SectionTitle title="落地价降多少能打平？" description={`按当前 ${years} 年持有成本对比，固定对手报价。`} />
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {[
          { label: '待议价车型', selected: car, options: choices, change: setTargetId },
          { label: '对比车型', selected: rival, options: others, change: setRivalId },
        ].map(({ label, selected, options, change }) => (
          <label key={label} className="min-w-0 space-y-1.5 text-[11px] text-mist-400">
            <span>{label}</span>
            <select aria-label={label} className="field" value={selected.id} onChange={(e) => change(e.target.value)}>
              {options.map((v) => <option key={v.id} value={v.id}>{fullVehicleName(v)}</option>)}
            </select>
            <span className="block">落地 {formatYuan(costs[selected.id].purchase)} · 总成本 {formatYuan(costs[selected.id].total)}</span>
          </label>
        ))}
      </div>
      <div className="mt-3 rounded-lg bg-accent/[0.06] px-3 py-2.5 text-xs leading-5 text-accent" aria-live="polite">
        {result.status === 'missing' && '需补齐两车落地价和能源类型。'}
        {result.status === 'already' && (result.gap === 0 ? '持有成本已打平。' : `无需降价，${car.model} 已省 ${formatYuan(-result.gap)}。`)}
        {result.status === 'unreachable' && '即使落地价降到 0 元，持有成本仍高于对方。'}
        {result.status === 'reduce' && `${car.model} 总成本高 ${formatYuan(result.gap)}，落地价需降约 ${formatYuan(result.reduction)}，目标约 ${formatYuan(result.target)}。`}
      </div>
      <p className="mt-2 text-[10px] leading-4 text-mist-500">按最终落地价议价，不能直接换算为裸车优惠。落地价每降 1 元，残值和机会成本同步下降，持有成本净减 {costs[car.id].landingFactor.toFixed(3)} 元。</p>
    </section>
  )
}
