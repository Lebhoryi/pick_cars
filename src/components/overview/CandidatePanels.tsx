import { Link } from 'react-router-dom'
import { Badge, SectionTitle } from '@/components/ui/primitives'
import { compareKeyCandidates, dataHealth, fullVehicleName, groupedGaps, staleQuoteDays, vehicleName } from '@/lib/analytics'
import { cn, formatNumber, formatYuan } from '@/lib/format'
import { useApp } from '@/store/AppStore'
import type { Vehicle } from '@/types'

const metrics = [
  { key: 'landing', label: '预计落地', unit: '元' },
  { key: 'range', label: 'CLTC 续航', unit: 'km' },
  { key: 'cost', label: '5 年总成本', unit: '元' },
] as const

export function KeyComparison({ vehicles }: { vehicles: Vehicle[] }) {
  const { data, priceMap, scoresResult } = useApp()
  const rows = compareKeyCandidates(vehicles, priceMap, data.settings)
  return (
    <section className="panel min-w-0 p-4 sm:p-5">
      <SectionTitle
        title="重点候选对比"
        description="按综合评分取前 3 款，差值相对首车。总成本按 5 年估算，其他假设沿用用车成本设置。"
        action={<Link className="text-[11px] text-accent" to="/cost">成本明细 →</Link>}
      />
      {rows.length === 0 ? (
        <p className="mt-4 text-xs text-mist-400">暂无符合条件的重点候选，可在车型库标记重点或调整硬性筛选。</p>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {rows.map(({ vehicle, delta, ...values }, index) => {
            const age = staleQuoteDays(priceMap[vehicle.id], data.settings.staleDays)
            return (
              <div key={vehicle.id} className="rounded-xl border border-line bg-white/[0.012] p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="size-2 rounded-full" style={{ backgroundColor: vehicle.accent }} />
                  <Link to={`/garage/${vehicle.id}`} className="text-sm font-semibold text-mist-100 hover:text-accent">
                    {vehicleName(vehicle)}
                  </Link>
                  {index === 0 && <Badge tone="teal">基准</Badge>}
                  {scoresResult.filters[vehicle.id]?.status === 'unknown' && <Badge tone="amber">筛选待核实</Badge>}
                </div>
                <p className="mt-1 text-[10.5px] text-mist-500">{vehicle.trim || '版本待补充'}</p>
                <dl className="mt-3 space-y-2">
                  {metrics.map(({ key, label, unit }) => {
                    const change = delta[key] === null ? null : Math.round(delta[key])
                    const better = change !== null && (key === 'range' ? change > 0 : change < 0)
                    return (
                      <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-2">
                        <dt className="text-[11px] text-mist-400">{label}</dt>
                        <dd className="num text-right text-xs font-medium text-mist-100">
                          {unit === '元' ? formatYuan(values[key]) : formatNumber(values[key], unit)}
                          {index > 0 && change !== null && (
                            <span className={cn('ml-2 text-[10.5px]', better ? 'text-positive' : 'text-mist-400')}>
                              {change === 0 ? '持平' : `${change > 0 ? '+' : ''}${formatNumber(change, unit)}`}
                            </span>
                          )}
                        </dd>
                      </div>
                    )
                  })}
                </dl>
                {age !== null && (
                  <Link to={`/prices?vehicle=${vehicle.id}`} className="mt-3 block text-[11px] text-amber-300">
                    报价已过期 · 距今 {age} 天，去复核 →
                  </Link>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function GapGroups({ groups }: Pick<ReturnType<typeof groupedGaps>, 'groups'>) {
  return groups.map(({ vehicle, gaps }) => (
    <details key={vehicle.id} className="rounded-lg border border-line/60 px-3 py-2">
      <summary className="cursor-pointer text-[11px] text-mist-300">
        {fullVehicleName(vehicle)} <span className="ml-1 text-amber-300">{gaps.length} 项</span>
      </summary>
      <ul className="mt-2 space-y-1 text-[11px] text-mist-400">
        {gaps.map((gap) => (
          <li key={gap.path}>{gap.label} · {gap.detail}</li>
        ))}
      </ul>
      <Link to={`/garage/${vehicle.id}`} className="mt-2 inline-block text-[11px] text-accent">查看车型资料 →</Link>
    </details>
  ))
}

export function GapPanel({ active, archived, health }: {
  active: Vehicle[]
  archived: Vehicle[]
  health: ReturnType<typeof dataHealth>
}) {
  const { data } = useApp()
  const current = groupedGaps(active, data.settings)
  const other = groupedGaps(archived, data.settings)
  return (
    <section className="panel p-4 sm:p-5">
      <SectionTitle
        title="待核实与数据缺口"
        description="统计重点关注和观察中的车型，展开车型查看全部缺口。"
        action={<Badge tone="amber">{current.count} 项</Badge>}
      />
      <div className="mt-4 space-y-2">
        <GapGroups groups={current.groups} />
        {current.count === 0 && <p className="text-xs text-mist-400">当前候选暂无待核实项。</p>}
        {other.count > 0 && (
          <details className="space-y-2 rounded-lg border border-dashed border-line-strong p-2.5">
            <summary className="cursor-pointer text-[11px] text-mist-400">暂时淘汰 / 已购买 · {other.count} 项</summary>
            <GapGroups groups={other.groups} />
          </details>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3 text-[10px] text-mist-500">
        <span>官方 {health.official} · 媒体/实测 {health.media} · 待核实 {health.unverified}</span>
        <Link to="/data" className="text-mist-400 hover:text-accent">数据管理 →</Link>
      </div>
    </section>
  )
}
