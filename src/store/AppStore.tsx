import {
  createContext,
  useCallback,
  useContext,
  useReducer,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from 'react'
import { Check, Info, TriangleAlert, X } from 'lucide-react'
import type {
  AppData,
  AppSettings,
  PriceQuote,
  ReviewRecord,
  SalesRecord,
  SalesSummary,
  ScoringState,
  Vehicle,
} from '@/types'
import { seedData } from '@/data/seed'
import { CONFLICT_MESSAGE, loadData, saveData } from '@/lib/storage'
import { STORAGE_KEY } from '@/lib/defaults'
import { buildPriceMap } from '@/lib/price'
import { buildSalesMap } from '@/lib/sales'
import { computeAllScores } from '@/lib/score'
import { cn } from '@/lib/format'

export type AppAction =
  | { type: 'UPSERT_VEHICLE'; vehicle: Vehicle }
  | { type: 'DELETE_VEHICLE'; id: string }
  | { type: 'ADD_QUOTE'; quote: PriceQuote }
  | { type: 'UPDATE_QUOTE'; quote: PriceQuote }
  | { type: 'DELETE_QUOTE'; id: string }
  | { type: 'UPSERT_SALES'; record: SalesRecord }
  | { type: 'DELETE_SALES'; id: string }
  | { type: 'UPSERT_REVIEW'; review: ReviewRecord }
  | { type: 'DELETE_REVIEW'; id: string }
  | { type: 'SET_SETTINGS'; settings: AppSettings }
  | { type: 'SET_SCORING'; scoring: ScoringState }
  | { type: 'SET_COMPARE_IDS'; ids: string[] }
  | { type: 'TOGGLE_COMPARE'; id: string }
  | { type: 'ADD_SNAPSHOT'; snapshot: ScoringState['snapshots'][number] }
  | { type: 'REPLACE_ALL'; data: AppData }
  | { type: 'RESET_SEED' }
  | { type: 'CLEAR_ALL' }

function reducer(state: AppData, action: AppAction): AppData {
  switch (action.type) {
    case 'UPSERT_VEHICLE': {
      const exists = state.vehicles.some((v) => v.id === action.vehicle.id)
      const vehicle = { ...action.vehicle, updatedAt: new Date().toISOString() }
      return {
        ...state,
        vehicles: exists
          ? state.vehicles.map((v) => (v.id === vehicle.id ? vehicle : v))
          : [...state.vehicles, vehicle],
      }
    }
    case 'DELETE_VEHICLE':
      return {
        ...state,
        vehicles: state.vehicles.filter((v) => v.id !== action.id),
        quotes: state.quotes.filter((q) => q.vehicleId !== action.id),
        sales: state.sales.filter((s) => s.vehicleId !== action.id),
        reviews: state.reviews.filter((r) => r.vehicleId !== action.id),
        compareIds: state.compareIds.filter((id) => id !== action.id),
        scoring: {
          ...state.scoring,
          snapshots: state.scoring.snapshots.map((s) => ({
            ...s,
            entries: s.entries.filter((e) => e.vehicleId !== action.id),
          })),
        },
      }
    case 'ADD_QUOTE':
      return { ...state, quotes: [...state.quotes, action.quote] }
    case 'UPDATE_QUOTE':
      return {
        ...state,
        quotes: state.quotes.map((q) => (q.id === action.quote.id ? action.quote : q)),
      }
    case 'DELETE_QUOTE':
      return { ...state, quotes: state.quotes.filter((q) => q.id !== action.id) }
    case 'UPSERT_SALES': {
      const record = action.record
      const rest = state.sales.filter(
        (s) => s.id !== record.id && !(s.vehicleId === record.vehicleId && s.month === record.month),
      )
      const sales = [...rest, record].sort(
        (a, b) => a.vehicleId.localeCompare(b.vehicleId) || a.month.localeCompare(b.month),
      )
      return { ...state, sales }
    }
    case 'DELETE_SALES':
      return { ...state, sales: state.sales.filter((s) => s.id !== action.id) }
    case 'UPSERT_REVIEW': {
      const exists = state.reviews.some((r) => r.id === action.review.id)
      return {
        ...state,
        reviews: exists
          ? state.reviews.map((r) => (r.id === action.review.id ? action.review : r))
          : [...state.reviews, action.review],
      }
    }
    case 'DELETE_REVIEW':
      return { ...state, reviews: state.reviews.filter((r) => r.id !== action.id) }
    case 'SET_SETTINGS':
      return { ...state, settings: action.settings }
    case 'SET_SCORING':
      return { ...state, scoring: { ...action.scoring, snapshots: action.scoring.snapshots.slice(-40) } }
    case 'SET_COMPARE_IDS': {
      const valid = action.ids.filter((id) => state.vehicles.some((v) => v.id === id)).slice(0, 6)
      return { ...state, compareIds: valid }
    }
    case 'TOGGLE_COMPARE': {
      if (!state.vehicles.some((v) => v.id === action.id)) return state
      const exists = state.compareIds.includes(action.id)
      if (exists) return { ...state, compareIds: state.compareIds.filter((id) => id !== action.id) }
      if (state.compareIds.length >= 6) return state
      return { ...state, compareIds: [...state.compareIds, action.id] }
    }
    case 'ADD_SNAPSHOT':
      return {
        ...state,
        scoring: { ...state.scoring, snapshots: [...state.scoring.snapshots, action.snapshot].slice(-40) },
      }
    case 'REPLACE_ALL':
      return action.data
    case 'RESET_SEED':
      return seedData()
    case 'CLEAR_ALL':
      return {
        ...state,
        vehicles: [],
        quotes: [],
        sales: [],
        reviews: [],
        compareIds: [],
        scoring: { ...state.scoring, snapshots: [] },
      }
    default:
      return state
  }
}

export type ToastTone = 'success' | 'info' | 'warning' | 'error'
interface Toast {
  id: string
  message: string
  tone: ToastTone
}

interface AppContextValue {
  data: AppData
  dispatch: Dispatch<AppAction>
  priceMap: ReturnType<typeof buildPriceMap>
  scoresResult: ReturnType<typeof computeAllScores>
  salesMap: Record<string, SalesSummary>
  saveStatus: { state: 'saved' | 'saving' | 'error'; at: string | null; error: string | null; bytes: number }
  toast: (message: string, tone?: ToastTone) => void
}

const AppContext = createContext<AppContextValue | null>(null)

const TOAST_ICONS = {
  success: Check,
  info: Info,
  warning: TriangleAlert,
  error: TriangleAlert,
}

export function AppProvider({ children }: { children: ReactNode }) {
  const initial = useMemo(() => loadData(), [])
  const [data, dispatch] = useReducer(reducer, initial.data)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [saveStatus, setSaveStatus] = useState<AppContextValue['saveStatus']>(() => ({
    state: initial.warning ? 'error' : 'saved',
    at: null,
    error: initial.warning ?? null,
    bytes: new Blob([initial.original ?? '']).size,
  }))
  const toastTimers = useRef<number[]>([])
  const latestData = useRef(data)
  const base = useRef(initial)
  const saved = useRef(initial.needsSave ? null : data)
  const warned = useRef(false)

  const toast = useCallback((message: string, tone: ToastTone = 'success') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    setToasts((list) => [...list.slice(-3), { id, message, tone }])
    const timer = window.setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id))
    }, 4200)
    toastTimers.current.push(timer)
  }, [])

  useEffect(() => {
    return () => {
      toastTimers.current.forEach((timer) => window.clearTimeout(timer))
    }
  }, [])

  useEffect(() => {
    if (initial.warning) {
      const timer = window.setTimeout(() => toast(initial.warning ?? '', 'warning'), 400)
      return () => window.clearTimeout(timer)
    }
  }, [initial.warning, toast])

  const persist = useCallback(() => {
    if (saved.current === latestData.current) return
    const result = saveData(latestData.current, base.current)
    if (result.ok) {
      saved.current = latestData.current
      base.current = { ...base.current, original: result.text, backup: false, needsSave: false }
      setSaveStatus({ state: 'saved', at: new Date().toISOString(), error: null, bytes: result.bytes })
    } else {
      setSaveStatus({ state: 'error', at: null, error: result.error ?? '保存失败', bytes: result.bytes })
      if (!warned.current) {
        warned.current = true
        toast(result.error ?? '保存失败', 'error')
        window.setTimeout(() => {
          warned.current = false
        }, 10000)
      }
    }
  }, [toast])

  const requestSave = useCallback(() => {
    if (saved.current === latestData.current) return
    if (!navigator.locks) return persist()
    void navigator.locks.request(STORAGE_KEY, persist).catch(() => {
      setSaveStatus(s => ({ ...s, state: 'error', error: '无法获得浏览器写锁，请先导出本页 JSON。' }))
    })
  }, [persist])

  useEffect(() => {
    latestData.current = data
    if (saved.current === data) return
    setSaveStatus((s) => ({ ...s, state: 'saving' }))
    requestSave()
  }, [data, requestSave])

  useEffect(() => {
    const flush = (event: BeforeUnloadEvent) => {
      if (saved.current === latestData.current) return
      requestSave()
      if (saved.current !== latestData.current) event.preventDefault()
    }
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== localStorage || (event.key !== STORAGE_KEY && event.key !== null)) return
      if (localStorage.getItem(STORAGE_KEY) === base.current.original) return
      setSaveStatus(s => ({ ...s, state: 'error', error: CONFLICT_MESSAGE }))
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') requestSave()
    }
    window.addEventListener('beforeunload', flush)
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('beforeunload', flush)
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [requestSave])

  const priceMap = useMemo(
    () => buildPriceMap(data.vehicles, data.quotes, data.settings),
    [data.vehicles, data.quotes, data.settings],
  )
  const scoresResult = useMemo(
    () => computeAllScores(data.vehicles, data.quotes, data.settings, data.scoring, priceMap),
    [data.vehicles, data.quotes, data.settings, data.scoring, priceMap],
  )
  const salesMap = useMemo(() => buildSalesMap(data.vehicles, data.sales), [data.vehicles, data.sales])

  const value = useMemo<AppContextValue>(
    () => ({ data, dispatch, priceMap, scoresResult, salesMap, saveStatus, toast }),
    [data, priceMap, scoresResult, salesMap, saveStatus, toast],
  )

  return (
    <AppContext.Provider value={value}>
      {saveStatus.state === 'error' && (
        <div role="alert" className="sticky top-0 z-[90] bg-rose-950 px-4 py-2 text-center text-xs text-rose-100">
          {saveStatus.error} <a href="#/data" className="underline">打开数据管理</a>
        </div>
      )}
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[100] flex w-[min(360px,calc(100vw-2.5rem))] flex-col gap-2">
        {toasts.map((item) => {
          const Icon = TOAST_ICONS[item.tone]
          return (
            <div
              key={item.id}
              className={cn(
                'pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl animate-rise',
                item.tone === 'success' && 'border-teal-400/25 bg-teal-400/10 text-teal-50',
                item.tone === 'info' && 'border-sky-400/25 bg-sky-400/10 text-sky-50',
                item.tone === 'warning' && 'border-amber-400/30 bg-amber-400/10 text-amber-50',
                item.tone === 'error' && 'border-rose-400/30 bg-rose-400/10 text-rose-50',
              )}
            >
              <Icon className="mt-0.5 size-4 shrink-0" />
              <span className="flex-1 leading-5">{item.message}</span>
              <button
                type="button"
                aria-label="关闭提示"
                className="text-current/60 transition hover:text-current"
                onClick={() => setToasts((list) => list.filter((t) => t.id !== item.id))}
              >
                <X className="size-4" />
              </button>
            </div>
          )
        })}
      </div>
    </AppContext.Provider>
  )
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用')
  return ctx
}

export function useVehicle(id: string | undefined): Vehicle | null {
  const { data } = useApp()
  if (!id) return null
  return data.vehicles.find((v) => v.id === id) ?? null
}
