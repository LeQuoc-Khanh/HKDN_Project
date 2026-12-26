import { Loader2, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { USE_MOCK, resetMockStore } from '../services/api';

export function MockBanner({ onReset }: { onReset?: () => void }) {
  return (
    <div
      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
        USE_MOCK ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'
      }`}
    >
      {USE_MOCK ? <WifiOff size={14} /> : <Wifi size={14} />}
      <span>
        <b>{USE_MOCK ? 'Mock Mode' : 'Live Backend'}</b> —{' '}
        {USE_MOCK ? 'đọc Mock JSON trong src/mock (VITE_USE_MOCK=true)' : 'gọi FastAPI thật qua VITE_API_BASE_URL'}
      </span>
      {USE_MOCK && onReset && (
        <button
          type="button"
          onClick={() => {
            resetMockStore();
            onReset();
          }}
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 font-medium text-amber-800 hover:bg-amber-100"
        >
          <RefreshCw size={12} /> Reset mock data
        </button>
      )}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink-500">
      <Loader2 size={16} className="animate-spin" /> {label}
    </span>
  );
}
