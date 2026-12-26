import { Copy, Check } from 'lucide-react';
import { useState } from 'react';

export function JsonViewer({ value, maxHeight = 400 }: { value: unknown; maxHeight?: number }) {
  const [copied, setCopied] = useState(false);
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return (
    <div className="relative rounded-lg border border-ink-200 bg-ink-950">
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          });
        }}
        className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] text-ink-100 hover:bg-white/20"
      >
        {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}
      </button>
      <pre className="mono overflow-auto p-3 pr-16 text-emerald-100" style={{ maxHeight }}>
        {text}
      </pre>
    </div>
  );
}

export function InlineError({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{message}</div>;
}
