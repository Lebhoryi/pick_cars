import { lazy } from 'react'
import { Route, Routes } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'

const OverviewPage = lazy(() => import('@/pages/OverviewPage').then(m => ({ default: m.OverviewPage })))
const GaragePage = lazy(() => import('@/pages/GaragePage').then(m => ({ default: m.GaragePage })))
const VehicleDetailPage = lazy(() => import('@/pages/VehicleDetailPage').then(m => ({ default: m.VehicleDetailPage })))
const ComparePage = lazy(() => import('@/pages/ComparePage').then(m => ({ default: m.ComparePage })))
const ScorePage = lazy(() => import('@/pages/ScorePage').then(m => ({ default: m.ScorePage })))
const PricePage = lazy(() => import('@/pages/PricePage').then(m => ({ default: m.PricePage })))
const CostPage = lazy(() => import('@/pages/CostPage').then(m => ({ default: m.CostPage })))
const DataPage = lazy(() => import('@/pages/DataPage').then(m => ({ default: m.DataPage })))
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then(m => ({ default: m.SettingsPage })))
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage').then(m => ({ default: m.NotFoundPage })))

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<OverviewPage />} />
        <Route path="garage" element={<GaragePage />} />
        <Route path="garage/:id" element={<VehicleDetailPage />} />
        <Route path="compare" element={<ComparePage />} />
        <Route path="score" element={<ScorePage />} />
        <Route path="prices" element={<PricePage />} />
        <Route path="cost" element={<CostPage />} />
        <Route path="data" element={<DataPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
