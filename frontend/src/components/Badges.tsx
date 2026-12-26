import type { HttpMethod, TestType, ValidationStatus, RunStatus } from '../types';

export const methodColor: Record<string, string> = {
  GET: 'bg-sky-100 text-sky-700 border-sky-200',
  POST: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  PUT: 'bg-amber-100 text-amber-800 border-amber-200',
  PATCH: 'bg-violet-100 text-violet-700 border-violet-200',
  DELETE: 'bg-rose-100 text-rose-700 border-rose-200',
};

export function MethodBadge({ method }: { method: HttpMethod | string }) {
  return (
    <span className={`inline-flex w-[62px] justify-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold ${methodColor[method] || 'bg-ink-100 text-ink-700 border-ink-200'}`}>
      {method}
    </span>
  );
}

export const validationStyle: Record<ValidationStatus, { cls: string; dot: string; label: string }> = {
  Valid: { cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500', label: 'Valid (Ready)' },
  Warning: { cls: 'bg-amber-50 text-amber-800 border-amber-200', dot: 'bg-amber-500', label: 'Warning (Needs Review)' },
  'Invalid Schema': { cls: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500', label: 'Invalid Schema' },
};

export function ValidationBadge({ status, size = 'md' }: { status: ValidationStatus; size?: 'sm' | 'md' }) {
  const s = validationStyle[status] || validationStyle.Warning;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${s.cls} ${size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

export const typeStyle: Record<TestType, string> = {
  positive: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  negative: 'bg-rose-100 text-rose-700 border-rose-200',
  boundary: 'bg-violet-100 text-violet-700 border-violet-200',
};

export function TypeBadge({ type }: { type: TestType }) {
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold capitalize ${typeStyle[type] || 'bg-ink-100 text-ink-700 border-ink-200'}`}>
      {type}
    </span>
  );
}

export const runStyle: Record<RunStatus, string> = {
  PASS: 'bg-emerald-100 text-emerald-700 border-emerald-200',
  FAIL: 'bg-rose-100 text-rose-700 border-rose-200',
  ERROR: 'bg-orange-100 text-orange-700 border-orange-200',
};

export function RunBadge({ status }: { status: RunStatus }) {
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${runStyle[status] || ''}`}>{status}</span>
  );
}

export function TierDot({ passed }: { passed: boolean }) {
  return <span className={`inline-block h-2.5 w-2.5 rounded-full ${passed ? 'bg-emerald-500' : 'bg-rose-500'}`} />;
}

export function ruleChips(rule: Record<string, unknown>): string[] {
  const chips: string[] = [];
  if (rule.type) chips.push(String(rule.type));
  if (rule.format) chips.push(`format: ${rule.format}`);
  if (rule.min !== undefined) chips.push(`min: ${rule.min}`);
  if (rule.max !== undefined) chips.push(`max: ${rule.max}`);
  if (rule.minLength !== undefined) chips.push(`minLen: ${rule.minLength}`);
  if (rule.maxLength !== undefined) chips.push(`maxLen: ${rule.maxLength}`);
  if (rule.pattern) chips.push(`pattern: ${rule.pattern}`);
  if (Array.isArray(rule.enum)) chips.push(`enum: [${rule.enum.join(', ')}]`);
  if (rule.default !== undefined) chips.push(`default: ${JSON.stringify(rule.default)}`);
  return chips;
}
