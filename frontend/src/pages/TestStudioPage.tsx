import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Code2,
  GitBranch,
  KeyRound,
  Play,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Variable,
  Wrench,
  XCircle,
} from 'lucide-react';
import { api } from '../services/api';
import type { DeclarativeTestSpec, EndpointSpec, TestCase, TestType, ValidationStatus } from '../types';
import { MethodBadge, TypeBadge, ValidationBadge } from '../components/Badges';
import { InlineError } from '../components/JsonViewer';
import { MockBanner, Spinner } from '../components/MockBanner';

const TEST_TYPES: TestType[] = ['positive', 'negative', 'boundary'];
const VALIDATION_STATUSES: ValidationStatus[] = ['Valid', 'Warning', 'Invalid Schema'];

function prettySpec(tc: TestCase): string {
  const { validation_status: _s, validation_errors: _e, updated_at: _u, ...spec } = tc;
  return JSON.stringify(spec, null, 2);
}

export default function TestStudioPage() {
  const [cases, setCases] = useState<TestCase[]>([]);
  const [endpoints, setEndpoints] = useState<EndpointSpec[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<TestType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<ValidationStatus | 'all'>('all');
  const [search, setSearch] = useState('');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [draftDirty, setDraftDirty] = useState(false);
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const [generateOpen, setGenerateOpen] = useState(false);
  const [genEndpointIds, setGenEndpointIds] = useState<string[]>([]);
  const [genTypes, setGenTypes] = useState<TestType[]>([...TEST_TYPES]);
  const [generating, setGenerating] = useState(false);
  const [genMsg, setGenMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tc, eps] = await Promise.all([api.getTestCases(), api.getEndpoints()]);
      setCases(tc);
      setEndpoints(eps.endpoints);
      setSelectedId((prev) => {
        const still = prev && tc.some((t) => t.test_id === prev);
        return still ? prev : tc[0]?.test_id || null;
      });
    } catch (e: any) {
      setError(e?.message || 'Không tải được test cases');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selected = useMemo(() => cases.find((c) => c.test_id === selectedId) || null, [cases, selectedId]);

  useEffect(() => {
    setDraft(selected ? prettySpec(selected) : '');
    setDraftDirty(false);
    setJsonError(null);
    setSaveMsg(null);
  }, [selected]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter((c) => {
      if (typeFilter !== 'all' && c.test_type !== typeFilter) return false;
      if (statusFilter !== 'all' && c.validation_status !== statusFilter) return false;
      if (q && !(`${c.title} ${c.test_id} ${c.endpoint_id} ${c.field_path}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [cases, typeFilter, statusFilter, search]);

  const counts = useMemo(() => {
    const byStatus: Record<ValidationStatus, number> = { Valid: 0, Warning: 0, 'Invalid Schema': 0 };
    const byType: Record<TestType, number> = { positive: 0, negative: 0, boundary: 0 };
    for (const c of cases) {
      byStatus[c.validation_status] = (byStatus[c.validation_status] || 0) + 1;
      byType[c.test_type] = (byType[c.test_type] || 0) + 1;
    }
    return { byStatus, byType };
  }, [cases]);

  const endpointById = useMemo(() => {
    const m = new Map<string, EndpointSpec>();
    for (const e of endpoints) m.set(e.endpoint_id, e);
    return m;
  }, [endpoints]);

  const parseDraft = (): DeclarativeTestSpec | null => {
    try {
      const parsed = JSON.parse(draft);
      if (!parsed || typeof parsed !== 'object') throw new Error('Spec phải là một JSON object.');
      setJsonError(null);
      return parsed as DeclarativeTestSpec;
    } catch (e: any) {
      setJsonError(`JSON không hợp lệ: ${e?.message || e}`);
      return null;
    }
  };

  const onSave = async () => {
    if (!selected) return;
    const parsed = parseDraft();
    if (!parsed) return;
    setSaving(true);
    setSaveMsg(null);
    try {
      const updated = await api.updateTest(selected.test_id, parsed);
      setCases((prev) => prev.map((c) => (c.test_id === updated.test_id ? updated : c)));
      setSaveMsg(`Đã lưu & re-validate → ${updated.validation_status}`);
    } catch (e: any) {
      setError(e?.message || 'Lưu thất bại');
    } finally {
      setSaving(false);
    }
  };

  const onRevalidate = async () => {
    if (!selected) return;
    const parsed = parseDraft();
    if (!parsed) return;
    setValidating(true);
    setSaveMsg(null);
    try {
      const res = await api.validateTests({ spec: parsed });
      const r = res.results[0];
      if (r) {
        const merged: TestCase = { ...parsed, test_id: selected.test_id, validation_status: r.validation_status, validation_errors: r.validation_errors, updated_at: new Date().toISOString() };
        setCases((prev) => prev.map((c) => (c.test_id === selected.test_id ? { ...c, validation_status: r.validation_status, validation_errors: r.validation_errors } : c)));
        setSaveMsg(`Static Validation Gate: ${r.validation_status}`);
        void merged;
      }
    } catch (e: any) {
      setError(e?.message || 'Validate thất bại');
    } finally {
      setValidating(false);
    }
  };

  const onValidateAll = async () => {
    setValidating(true);
    setSaveMsg(null);
    try {
      const res = await api.validateTests({ test_case_ids: cases.map((c) => c.test_id) });
      const map = new Map(res.results.map((r) => [r.test_id, r]));
      setCases((prev) =>
        prev.map((c) => {
          const r = map.get(c.test_id);
          return r ? { ...c, validation_status: r.validation_status, validation_errors: r.validation_errors } : c;
        })
      );
      setSaveMsg(`Đã chạy Validation Gate cho ${res.results.length} test cases.`);
    } catch (e: any) {
      setError(e?.message || 'Validate all thất bại');
    } finally {
      setValidating(false);
    }
  };

  const openGenerate = () => {
    setGenEndpointIds(endpoints.map((e) => e.endpoint_id));
    setGenTypes([...TEST_TYPES]);
    setGenMsg(null);
    setGenerateOpen(true);
  };

  const onGenerate = async () => {
    if (!genEndpointIds.length || !genTypes.length) return;
    setGenerating(true);
    setGenMsg(null);
    try {
      const res = await api.generateTests({ spec_id: 'spec_v1_001', endpoint_ids: genEndpointIds, test_types: genTypes });
      const fresh = res.test_cases;
      setCases((prev) => {
        const replaced = new Set(fresh.map((t) => t.endpoint_id));
        return [...prev.filter((t) => !replaced.has(t.endpoint_id)), ...fresh];
      });
      setGenerateOpen(false);
      setGenMsg(`Hybrid Generator đã sinh ${fresh.length} Declarative Test Spec (Auto-heal: ${res.healed_count ?? 0}).`);
      if (fresh[0]) setSelectedId(fresh[0].test_id);
    } catch (e: any) {
      setError(e?.message || 'Generate thất bại');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-brand-600">Màn hình 2 · [Generate & Validate]</div>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink-900">AI Test Case Studio</h1>
          <p className="text-sm text-ink-500">
            Sinh Declarative Test Spec (JSON) bằng Hybrid AI, kiểm duyệt qua Static Validation Gate và chỉnh sửa trực tiếp.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-ghost" disabled={validating || !cases.length} onClick={onValidateAll}>
            {validating ? <Spinner label="Đang validate..." /> : <><ShieldCheck size={15} /> Validate tất cả</>}
          </button>
          <button type="button" className="btn-primary" onClick={openGenerate}>
            <Sparkles size={16} /> AI Generate
          </button>
        </div>
      </div>

      <MockBanner
        onReset={() => {
          setSelectedId(null);
          load();
        }}
      />

      {genMsg && <div className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-800">{genMsg}</div>}
      <InlineError message={error} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Tổng test case" value={cases.length} />
        {TEST_TYPES.map((t) => (
          <Stat key={t} label={`Nhóm ${t}`} value={counts.byType[t]} tone={t} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {VALIDATION_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(statusFilter === s ? 'all' : s)}
            className={`card flex items-center justify-between p-3 text-left transition hover:border-brand-300 ${statusFilter === s ? 'ring-2 ring-brand-300' : ''}`}
          >
            <ValidationBadge status={s} />
            <span className="text-xl font-bold text-ink-900">{counts.byStatus[s]}</span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[420px_minmax(0,1fr)]">
        <section className="card flex flex-col overflow-hidden">
          <div className="space-y-3 border-b border-ink-100 p-4">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input className="input pl-8" placeholder="Tìm theo tiêu đề, endpoint_id, field_path..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['all', ...TEST_TYPES] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize transition ${
                    typeFilter === t ? 'border-brand-500 bg-brand-600 text-white' : 'border-ink-200 bg-white text-ink-600 hover:bg-ink-50'
                  }`}
                >
                  {t === 'all' ? 'Tất cả nhóm' : t}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['all', ...VALIDATION_STATUSES] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    statusFilter === s ? 'border-brand-500 bg-brand-600 text-white' : 'border-ink-200 bg-white text-ink-600 hover:bg-ink-50'
                  }`}
                >
                  {s === 'all' ? 'Mọi trạng thái' : s}
                </button>
              ))}
            </div>
          </div>
          <div className="max-h-[680px] flex-1 overflow-auto p-2">
            {loading && <div className="p-8 text-center"><Spinner label="Đang tải test cases..." /></div>}
            {!loading && filtered.length === 0 && <div className="p-8 text-center text-sm text-ink-400">Không có test case khớp bộ lọc.</div>}
            {filtered.map((tc) => {
              const ep = endpointById.get(tc.endpoint_id);
              const active = tc.test_id === selectedId;
              return (
                <button
                  key={tc.test_id}
                  type="button"
                  onClick={() => setSelectedId(tc.test_id)}
                  className={`mb-1.5 w-full rounded-lg border p-3 text-left transition ${
                    active ? 'border-brand-300 bg-brand-50' : 'border-ink-100 bg-white hover:bg-ink-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {ep && <MethodBadge method={ep.method} />}
                    <TypeBadge type={tc.test_type} />
                    <span className="ml-auto font-mono text-[10.5px] text-ink-400">{tc.test_id}</span>
                  </div>
                  <div className="mt-1.5 line-clamp-2 text-[13px] font-semibold text-ink-900">{tc.title}</div>
                  <div className="mt-1 truncate font-mono text-[11px] text-ink-500">
                    {tc.endpoint_id} · {ep?.path || ''} · {tc.field_path}
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <ValidationBadge status={tc.validation_status} size="sm" />
                    {tc.validation_errors.length > 0 && (
                      <span className="text-[11px] text-ink-400">{tc.validation_errors.length} vấn đề</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="min-w-0 space-y-4">
          {!selected ? (
            <div className="card p-10 text-center text-sm text-ink-400">Chọn một test case để xem & chỉnh sửa Declarative Test Spec.</div>
          ) : (
            <>
              <div className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <TypeBadge type={selected.test_type} />
                      <ValidationBadge status={selected.validation_status} />
                      <span className="font-mono text-[11px] text-ink-400">{selected.test_id}</span>
                    </div>
                    <h2 className="mt-2 text-lg font-bold text-ink-900">{selected.title}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-500">
                      <code className="rounded bg-ink-100 px-1.5 py-0.5 font-mono">{selected.endpoint_id}</code>
                      <span>{endpointById.get(selected.endpoint_id)?.path}</span>
                      <ChevronRight size={12} />
                      <code className="rounded bg-ink-100 px-1.5 py-0.5 font-mono">{selected.field_path}</code>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-ghost" disabled={validating} onClick={onRevalidate}>
                      {validating ? <Spinner /> : <><ShieldCheck size={15} /> Validate lại</>}
                    </button>
                    <button type="button" className="btn-primary" disabled={saving || !draftDirty} onClick={onSave}>
                      {saving ? <Spinner /> : <><Save size={15} /> Lưu & Re-validate</>}
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Meta label="endpoint_id" value={selected.endpoint_id} />
                  <Meta label="field_path" value={selected.field_path} />
                  <Meta label="rule_hash" value={selected.rule_hash} />
                </div>

                {selected.validation_errors.length > 0 && (
                  <div className="mt-4 space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wide text-ink-500">Validation Gate — chi tiết lỗi / cảnh báo</div>
                    {selected.validation_errors.map((err, i) => {
                      const isErr = err.severity !== 'warning';
                      return (
                        <div
                          key={i}
                          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
                            isErr ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {isErr ? <XCircle size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
                          <div>
                            {err.field_path && <code className="mr-1.5 rounded bg-white/60 px-1.5 py-0.5 font-mono text-[11px]">{err.field_path}</code>}
                            {err.code && <span className="mr-1.5 font-mono text-[11px] font-bold opacity-70">{err.code}</span>}
                            <span>{err.message}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {saveMsg && (
                  <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                    <CheckCircle2 size={15} /> {saveMsg}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <InfoCard icon={<GitBranch size={15} />} title="DAG Prerequisites">
                  {selected.prerequisites && selected.prerequisites.length > 0 ? (
                    <ol className="space-y-2">
                      {selected.prerequisites.map((p, i) => (
                        <li key={i} className="rounded-lg border border-ink-100 bg-ink-50/60 p-2 text-xs">
                          <div className="font-mono font-semibold text-ink-800">{i + 1}. {p.action}</div>
                          {p.extract && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {Object.entries(p.extract).map(([k, v]) => (
                                <span key={k} className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-ink-600">{`{{${k}}}`} ← {v}</span>
                              ))}
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <Empty text="Không yêu cầu prerequisites." />
                  )}
                </InfoCard>
                <InfoCard icon={<Variable size={15} />} title="Dynamic Vars">
                  {selected.extract_vars && Object.keys(selected.extract_vars).length > 0 ? (
                    <div className="space-y-1.5">
                      {Object.entries(selected.extract_vars).map(([k, v]) => (
                        <div key={k} className="flex items-center gap-1.5 rounded-lg bg-ink-50 px-2 py-1.5 font-mono text-[11.5px]">
                          <KeyRound size={12} className="text-brand-500" />
                          <span className="text-brand-700">{`{{${k}}}`}</span>
                          <span className="text-ink-400">←</span>
                          <span className="text-ink-700">{v}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <Empty text="Không trích xuất biến động." />
                  )}
                  {selected.assertions?.business_check && (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-2 text-xs text-sky-800">
                      <Play size={13} className="mt-0.5 shrink-0" />
                      <span>
                        <b>Business State:</b> {selected.assertions.business_check.method} {selected.assertions.business_check.path} → {selected.assertions.business_check.expected_status}
                      </span>
                    </div>
                  )}
                </InfoCard>
                <InfoCard icon={<Trash2 size={15} />} title="Teardown">
                  {selected.teardown ? (
                    <div className="rounded-lg border border-ink-100 bg-ink-50/60 p-2 font-mono text-xs text-ink-800">
                      {selected.teardown.method} {selected.teardown.path}
                    </div>
                  ) : (
                    <Empty text="Test không tạo dữ liệu rác — bỏ qua teardown." />
                  )}
                </InfoCard>
              </div>

              <div className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-ink-800">
                    <Code2 size={16} className="text-brand-600" /> Declarative Test Spec (JSON)
                    {draftDirty && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-700">unsaved</span>}
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className="btn-ghost !py-1.5 !text-xs" onClick={() => selected && (setDraft(prettySpec(selected)), setDraftDirty(false), setJsonError(null))}>
                      <RefreshCw size={13} /> Hoàn tác
                    </button>
                    <button type="button" className="btn-primary !py-1.5 !text-xs" disabled={saving || !draftDirty} onClick={onSave}>
                      <Wrench size={13} /> Lưu thay đổi
                    </button>
                  </div>
                </div>
                <div className="p-4">
                  <textarea
                    spellCheck={false}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      setDraftDirty(true);
                      setSaveMsg(null);
                      try {
                        JSON.parse(e.target.value);
                        setJsonError(null);
                      } catch (err: any) {
                        setJsonError(`JSON không hợp lệ: ${err?.message}`);
                      }
                    }}
                    className="mono h-[460px] w-full resize-y rounded-lg border border-ink-200 bg-ink-950 p-4 text-emerald-100 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
                  />
                  {jsonError && (
                    <div className="mt-2 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                      <XCircle size={15} /> {jsonError}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {generateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/50 p-4" onClick={() => !generating && setGenerateOpen(false)}>
          <div className="w-full max-w-lg rounded-xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 border-b border-ink-100 px-5 py-4">
              <Sparkles size={18} className="text-brand-600" />
              <div>
                <div className="text-sm font-bold text-ink-900">Hybrid AI Generate — Declarative Test Spec</div>
                <div className="text-xs text-ink-500">Rule-based skeleton + Gemini (Structured Outputs) → Static Validation Gate + Auto-heal</div>
              </div>
            </div>
            <div className="space-y-4 p-5">
              <div>
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-ink-600">
                  <span>Chọn endpoint cần sinh test ({genEndpointIds.length}/{endpoints.length})</span>
                  <button
                    type="button"
                    className="text-brand-600 hover:underline"
                    onClick={() => setGenEndpointIds(genEndpointIds.length === endpoints.length ? [] : endpoints.map((e) => e.endpoint_id))}
                  >
                    {genEndpointIds.length === endpoints.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
                  </button>
                </div>
                <div className="max-h-56 space-y-1 overflow-auto rounded-lg border border-ink-200 p-2">
                  {endpoints.map((ep) => {
                    const checked = genEndpointIds.includes(ep.endpoint_id);
                    return (
                      <label key={ep.endpoint_id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-ink-50">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setGenEndpointIds((p) => (checked ? p.filter((id) => id !== ep.endpoint_id) : [...p, ep.endpoint_id]))}
                        />
                        <MethodBadge method={ep.method} />
                        <span className="truncate font-mono text-ink-800">{ep.path}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
              <div>
                <div className="mb-2 text-xs font-semibold text-ink-600">Nhóm test sinh ra</div>
                <div className="flex gap-2">
                  {TEST_TYPES.map((t) => {
                    const on = genTypes.includes(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setGenTypes((p) => (on ? p.filter((x) => x !== t) : [...p, t]))}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize ${
                          on ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-500'
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-ink-100 px-5 py-3">
              <button type="button" className="btn-ghost" disabled={generating} onClick={() => setGenerateOpen(false)}>
                Huỷ
              </button>
              <button type="button" className="btn-primary" disabled={generating || !genEndpointIds.length || !genTypes.length} onClick={onGenerate}>
                {generating ? <Spinner label="AI đang sinh spec..." /> : <><Sparkles size={15} /> Generate</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: TestType }) {
  const cls = tone === 'positive' ? 'text-emerald-600' : tone === 'negative' ? 'text-rose-600' : tone === 'boundary' ? 'text-violet-600' : 'text-ink-900';
  return (
    <div className="card p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{label}</div>
      <div className={`mt-0.5 text-2xl font-bold ${cls}`}>{value}</div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2">
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-ink-500">{label}</div>
      <div className="mt-0.5 break-all font-mono text-[12px] text-ink-800">{value}</div>
    </div>
  );
}

function InfoCard({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="card p-4">
      <div className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-600">
        <span className="text-brand-600">{icon}</span> {title}
      </div>
      {children}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-lg border border-dashed border-ink-200 px-3 py-4 text-center text-xs text-ink-400">{text}</div>;
}
