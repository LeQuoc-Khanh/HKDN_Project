import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { Activity, FlaskConical, FolderTree, Sparkles } from 'lucide-react';
import ApiExplorerPage from './pages/ApiExplorerPage';
import TestStudioPage from './pages/TestStudioPage';
import ExecutionDashboardPage from './pages/ExecutionDashboardPage';
import { USE_MOCK } from './services/api';

const NAV = [
  { to: '/explorer', label: 'API Explorer', sub: 'Swagger V1 & Rules', icon: FolderTree },
  { to: '/studio', label: 'AI Test Case Studio', sub: 'Generate · Validate · Edit', icon: FlaskConical },
  { to: '/dashboard', label: 'Execution Dashboard', sub: 'Coverage · 3-Tier Logs', icon: Activity },
];

export default function App() {
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-ink-200 bg-white md:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white">
            <Sparkles size={18} />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight text-ink-900">API Testing Platform</div>
            <div className="text-[11px] font-medium text-ink-500">Challenge #1 · Backend V1</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-2">
          {NAV.map(({ to, label, sub, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `flex items-start gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
                  isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon size={17} className={`mt-0.5 ${isActive ? 'text-brand-600' : 'text-ink-400'}`} />
                  <div>
                    <div className="font-semibold leading-tight">{label}</div>
                    <div className="text-[11px] text-ink-400">{sub}</div>
                  </div>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-ink-100 px-5 py-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-ink-500">
            <span>Pipeline</span>
            <span className={USE_MOCK ? 'text-amber-600' : 'text-emerald-600'}>{USE_MOCK ? 'MOCK' : 'LIVE'}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1 text-[10px] font-semibold uppercase tracking-wide text-ink-500">
            {['Generate', 'Validate', 'Execute', 'Maintain'].map((s, i) => (
              <span key={s} className="rounded bg-ink-100 px-1.5 py-0.5">
                {i + 1}. {s}
              </span>
            ))}
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 overflow-x-auto border-b border-ink-200 bg-white px-4 py-3 md:hidden">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  isActive ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-700'
                }`
              }
            >
              <Icon size={14} /> {label}
            </NavLink>
          ))}
        </header>
        <div className="min-w-0 flex-1 p-4 md:p-6">
          <Routes>
            <Route path="/" element={<Navigate to="/explorer" replace />} />
            <Route path="/explorer" element={<ApiExplorerPage />} />
            <Route path="/studio" element={<TestStudioPage />} />
            <Route path="/dashboard" element={<ExecutionDashboardPage />} />
            <Route path="*" element={<Navigate to="/explorer" replace />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}
