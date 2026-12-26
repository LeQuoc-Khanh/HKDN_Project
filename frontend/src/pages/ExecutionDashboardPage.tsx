import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Gauge,
  PlayCircle,
  Trash2,
  XCircle,
  AlertTriangle,
  ListChecks,
} from 'lucide-react';
import { api, USE_MOCK } from '../services/api';
import type { CoverageReport, EndpointSpec, ExecutionResult, RunStatus, TestCase, TestType, ValidationStatus } from '../types';
import { MethodBadge, RunBadge, TierDot, TypeBadge, ValidationBadge } from '../components/Badges';
import { JsonViewer, InlineError } from '../components/JsonViewer';
import { MockBanner, Spinner } from '../components/MockBanner';

const TARGET_URL = import.meta.env.VITE_TARGET_BACKEND_V1_URL || 'http://localhost:8001';

export default function ExecutionDashboardPage() {
  const [cases, setCases] = useState<TestCase[]>([]);
  const [endpoints, setEndpoints] = useState<EndpointSpec[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [targetUrl, setTargetUrl] = useState(TARGET_URL);
  const [running, setRunning] = useState(false);
  const [runBatchId, setRunBatchId] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<CoverageReport | null>(null);
  const [results, setResults] = useState<ExecutionResult[]>([]);
  const [statusFilter, setStatusFilter] = useState<RunStatus | 'all'>('all');
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tc, eps] = await Promise.all([api.getTestCases(), api.getEndpoints()]);
      setCases(tc);
      setEndpoints(eps.endpoints);

      const runnable = tc.filter((t) => t.validation_status !== 'Invalid Schema').map((t) => t.test_id);
      setSelectedIds(runnable);

      if (USE_MOCK) {
        const sample = await api.getSampleRun();
        setRunBatchId(sample.run_batch_id);
        setResults(sample.results || []);
        const cov = await api.getCoverage(sample.run_batch_id);
        setCoverage(cov);
      }
    } catch (e: any) {
      setError(e?.message || 'Không tải được dữ liệu');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const endpointById = useMemo(() => {
    const m = new Map<string, EndpointSpec>();
    for (const e of endpoints) m.set(e.endpoint_id, e);
    return m;
  }, [endpoints]);

  const toggleId = (id: string) => setSelectedIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const onExecute = async () => {
    if (!selectedIds.length) return;
    setRunning(true);
    setError(null);
    try {
      const res = await api.executeRun({
        spec_id: 'spec_v1_001',
        test_case_ids: selectedIds,
        target_base_url: targetUrl,
      });
      setRunBatchId(res.run_batch_id);
      setResults(res.results || []);
      setExpanded(null);
      const cov = await api.getCoverage(res.run_batch_id);
      setCoverage(cov);
    } catch (e: any) {
      setError(e?.message || 'Chạy batch thất bại');
    } finally {
      setRunning(false);
    }
  };

  const filteredResults = useMemo(
    () => (statusFilter === 'all' ? results : results.filter((r) => r.overall_status === statusFilter)),
    [results, statusFilter]
  );

  const stats = useMemo(() => {
    const pass = results.filter((r) => r.overall_status === 'PASS').length;
    const fail = results.filter((r) => r.overall_status === 'FAIL').length;
    const err = results.filter((r) => r.overall_status === 'ERROR').length;
    const total = results.length;
    const avgLatency = total ? Math.round(results.reduce((s, r) => s + (r.latency_ms || 0), 0) / total) : 0;

    const tiers = {
      http: results.filter((r) => r.tiers.http_status.passed).length,
      schema: results.filter((r) => r.tiers.response_schema.passed).length,
      business: results.filter((r) => r.tiers.business_state.passed).length,
    };
    const teardown = {
      cleaned: results.filter((r) => r.teardown_status === 'CLEANED').length,
      notRequired: results.filter((r) => r.teardown_status === 'NOT_REQUIRED').length,
      failed: results.filter((r) => r.teardown_status === 'FAILED').length,
    };
    return { pass, fail, err, total, avgLatency, tiers, teardown };
  }, [results]);

  const endpointCoveragePct = coverage?.endpoint_coverage_pct ?? 0;
  const methodCoveragePct = coverage?.method_coverage_pct ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-brand-600">Màn hình 3 · [Execute & Maintain]</div>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink-900">Execution Dashboard</h1>
          <p className="text-sm text-ink-500">Chạy batch trên Backend V1, theo dõi % Coverage và log chi tiết 3 tầng assertion + Teardown.</p>
        </div>
        {runBatchId && (
          <div className="flex items-center gap-2 rounded-lg border border-ink-200 bg-white px-3 py-2 text-xs text-ink-600">
            <span className="font-semibold text-ink-500">run_batch_id</span>
            <code className="font-mono text-ink-900">{runBatchId}</code>
          </div>
        )}
      </div>

      <MockBanner
        onReset={() => {
          setRunBatchId(null);
          setCoverage(null);
          setResults([]);
          load();
        }}
      />
      <InlineError message={error} />

      <section className="card p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[260px] flex-1">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-ink-500">TARGET_BACKEND_V1_URL</label>
            <input className="input font-mono" value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} />
          </div>
          <button type="button" className="btn-primary" disabled={running || !selectedIds.length} onClick={onExecute}>
            {running ? <Spinner label="Runner đang thực thi DAG..." /> : <><PlayCircle size={16} /> Run Batch ({selectedIds.length} test)</>}
          </button>
        </div>

        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-ink-600">
            <span>Test cases qua Validation Gate ({selectedIds.length}/{cases.filter((c) => c.validation_status !== 'Invalid Schema').length} runnable)</span>
            <button
              type="button"
              className="text-brand-600 hover:underline"
              onClick={() => setSelectedIds(cases.filter((c) => c.validation_status !== 'Invalid Schema').map((c) => c.test_id))}
            >
              Chọn toàn bộ runnable
            </button>
          </div>
          <div className="grid max-h-44 grid-cols-1 gap-1.5 overflow-auto rounded-lg border border-ink-200 p-2 sm:grid-cols-2 lg:grid-cols-3">
            {cases.map((c) => {
              const runnable = c.validation_status !== 'Invalid Schema';
              const checked = selectedIds.includes(c.test_id);
              return (
                <label
                  key={c.test_id}
                  className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-xs ${
                    runnable ? 'cursor-pointer border-ink-100 hover:bg-ink-50' : 'cursor-not-allowed border-transparent opacity-55'
                  }`}
                >
                  <input type="checkbox" disabled={!runnable} checked={checked} onChange={() => toggleId(c.test_id)} />
                  <TypeBadge type={c.test_type} />
                  <span className="truncate font-medium text-ink-800" title={c.title}>{c.title}</span>
                  <span className="ml-auto shrink-0"><ValidationBadge status={c.validation_status} size="sm" /></span>
                </label>
              );
            })}
          </div>
        </div>
      </section>

      {loading && !coverage ? (
        <div className="card flex items-center justify-center p-16"><Spinner label="Đang tải dashboard..." /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi icon={<ListChecks size={16} />} label="Tổng test đã chạy" value={String(stats.total)} />
            <Kpi icon={<CheckCircle2 size={16} />} label="PASS" value={String(stats.pass)} tone="emerald" />
            <Kpi icon={<XCircle size={16} />} label="FAIL" value={String(stats.fail)} tone="rose" />
            <Kpi icon={<AlertTriangle size={16} />} label="ERROR" value={String(stats.err)} tone="orange" />
            <Kpi icon={<Clock size={16} />} label="Latency trung bình" value={`${stats.avgLatency} ms`} />
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div className="card space-y-5 p-5 lg:col-span-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink-800">
                <BarChart3 size={16} className="text-brand-600" /> Coverage Report
              </div>
              <CoverageBar label="Endpoint / Method Coverage" pct={endpointCoveragePct} color="bg-brand-500" />
              <CoverageBar label="HTTP Method Coverage" pct={methodCoveragePct} color="bg-sky-500" />

              <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                <div>
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-ink-500">Endpoint đã phủ ({coverage?.covered_endpoints?.length ?? 0})</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(coverage?.covered_endpoints || []).map((id) => {
                      const ep = endpointById.get(id);
                      return (
                        <span key={id} className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
                          {ep && <span className="font-mono font-bold">{ep.method}</span>} {ep?.path || id}
                        </span>
                      );
                    })}
                    {!coverage?.covered_endpoints?.length && <span className="text-xs text-ink-400">Chưa có endpoint nào được phủ.</span>}
                  </div>
                </div>
                <div>
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-ink-500">Chưa phủ ({coverage?.uncovered_endpoints?.length ?? 0})</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(coverage?.uncovered_endpoints || []).map((id) => {
                      const ep = endpointById.get(id);
                      return (
                        <span key={id} className="inline-flex items-center gap-1 rounded-md border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-[11px] font-medium text-ink-600">
                          {ep && <span className="font-mono font-bold">{ep.method}</span>} {ep?.path || id}
                        </span>
                      );
                    })}
                    {!coverage?.uncovered_endpoints?.length && <span className="text-xs text-ink-400">Đã phủ toàn bộ endpoint.</span>}
                  </div>
                </div>
              </div>
            </div>

            <div className="card flex flex-col p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink-800">
                <Gauge size={16} className="text-brand-600" /> Tỷ lệ Pass / Fail
              </div>
              <div className="mt-4 flex items-center justify-center">
                <DonutChart pass={stats.pass} fail={stats.fail} error={stats.err} />
              </div>
              <div className="mt-4 space-y-1.5 text-xs">
                <LegendRow color="bg-emerald-500" label="PASS" value={stats.pass} total={stats.total} />
                <LegendRow color="bg-rose-500" label="FAIL" value={stats.fail} total={stats.total} />
                <LegendRow color="bg-orange-400" label="ERROR" value={stats.err} total={stats.total} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <div className="card p-5 lg:col-span-2">
              <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-ink-800">
                <Activity size={16} className="text-brand-600" /> Assertion 3 tầng — tỷ lệ Pass
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <TierSummary title="Tầng 1 · HTTP Status" passed={stats.tiers.http} total={stats.total} />
                <TierSummary title="Tầng 2 · Response Schema" passed={stats.tiers.schema} total={stats.total} />
                <TierSummary title="Tầng 3 · Business State" passed={stats.tiers.business} total={stats.total} />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2 text-xs text-ink-600">
                <span className="inline-flex items-center gap-1 font-semibold"><Trash2 size={13} /> Teardown:</span>
                <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-700">CLEANED {stats.teardown.cleaned}</span>
                <span className="rounded bg-ink-200 px-1.5 py-0.5 font-semibold text-ink-700">NOT_REQUIRED {stats.teardown.notRequired}</span>
                <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-700">FAILED {stats.teardown.failed}</span>
              </div>
            </div>

            <div className="card p-5">
              <div className="mb-4 text-sm font-semibold text-ink-800">Phân bổ Positive / Negative / Boundary</div>
              {coverage?.distribution ? (
                <div className="space-y-3">
                  {(['positive', 'negative', 'boundary'] as TestType[]).map((t) => {
                    const d = coverage.distribution![t];
                    const pct = d.total ? Math.round((d.passed / d.total) * 100) : 0;
                    const bar = t === 'positive' ? 'bg-emerald-500' : t === 'negative' ? 'bg-rose-500' : 'bg-violet-500';
                    return (
                      <div key={t}>
                        <div className="mb-1 flex items-center justify-between text-xs">
                          <TypeBadge type={t} />
                          <span className="text-ink-600">{d.passed}/{d.total} pass ({pct}%)</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-ink-100">
                          <div className={`h-full ${bar}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-ink-400">Chưa có dữ liệu phân bổ.</div>
              )}
              {coverage?.by_status && (
                <div className="mt-5 space-y-2 border-t border-ink-100 pt-4">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-ink-500">Theo Validation Gate</div>
                  {(Object.keys(coverage.by_status) as ValidationStatus[]).map((s) => (
                    <div key={s} className="flex items-center justify-between">
                      <ValidationBadge status={s} size="sm" />
                      <span className="text-sm font-bold text-ink-800">{coverage.by_status![s]}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-5 py-3">
              <div className="text-sm font-semibold text-ink-800">Kết quả thực thi ({filteredResults.length})</div>
              <div className="flex gap-1.5">
                {(['all', 'PASS', 'FAIL', 'ERROR'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                      statusFilter === s ? 'border-brand-500 bg-brand-600 text-white' : 'border-ink-200 bg-white text-ink-600 hover:bg-ink-50'
                    }`}
                  >
                    {s === 'all' ? 'Tất cả' : s}
                  </button>
                ))}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-ink-50 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                  <tr>
                    <th className="w-8 px-3 py-2.5" />
                    <th className="px-3 py-2.5">Test case</th>
                    <th className="px-3 py-2.5">Endpoint</th>
                    <th className="px-3 py-2.5">Nhóm</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Tầng 1 · HTTP</th>
                    <th className="px-3 py-2.5">Tầng 2 · Schema</th>
                    <th className="px-3 py-2.5">Tầng 3 · Business</th>
                    <th className="px-3 py-2.5">Teardown</th>
                    <th className="px-3 py-2.5 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {filteredResults.map((r) => {
                    const isOpen = expanded === r.test_id;
                    const ep = r.endpoint_id ? endpointById.get(r.endpoint_id) : undefined;
                    return (
                      <FragmentRow key={r.test_id}>
                        <tr className={`cursor-pointer transition hover:bg-ink-50 ${isOpen ? 'bg-brand-50/40' : ''}`} onClick={() => setExpanded(isOpen ? null : r.test_id)}>
                          <td className="px-3 py-3 text-ink-400">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</td>
                          <td className="max-w-[280px] px-3 py-3">
                            <div className="truncate font-medium text-ink-900">{r.test_title || r.test_id}</div>
                            <div className="font-mono text-[11px] text-ink-400">{r.test_id}</div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-1.5">
                              {ep ? <MethodBadge method={ep.method} /> : <span className="font-mono text-xs text-ink-500">{r.endpoint_id}</span>}
                              <span className="font-mono text-[12px] text-ink-700">{ep?.path || ''}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3">{r.test_type ? <TypeBadge type={r.test_type} /> : '—'}</td>
                          <td className="px-3 py-3"><RunBadge status={r.overall_status} /></td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-1.5"><TierDot passed={r.tiers.http_status.passed} /><span className="font-mono text-xs text-ink-700">{r.tiers.http_status.actual}/{r.tiers.http_status.expected}</span></div>
                          </td>
                          <td className="px-3 py-3"><div className="flex items-center gap-1.5"><TierDot passed={r.tiers.response_schema.passed} /><span className="text-xs text-ink-600">{r.tiers.response_schema.passed ? 'Pass' : `${r.tiers.response_schema.errors.length} lỗi`}</span></div></td>
                          <td className="px-3 py-3"><div className="flex items-center gap-1.5"><TierDot passed={r.tiers.business_state.passed} /><span className="text-xs text-ink-600">{r.tiers.business_state.passed ? 'Pass' : 'Fail'}</span></div></td>
                          <td className="px-3 py-3">
                            <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                              r.teardown_status === 'CLEANED' ? 'bg-emerald-100 text-emerald-700'
                              : r.teardown_status === 'FAILED' ? 'bg-rose-100 text-rose-700'
                              : 'bg-ink-100 text-ink-600'
                            }`}>{r.teardown_status}</span>
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs text-ink-700">{r.latency_ms} ms</td>
                        </tr>
                        {isOpen && (
                          <tr>
                            <td colSpan={10} className="bg-ink-50/70 px-5 py-4">
                              <ResultDetail r={r} />
                            </td>
                          </tr>
                        )}
                      </FragmentRow>
                    );
                  })}
                  {filteredResults.length === 0 && (
                    <tr>
                      <td colSpan={10} className="px-5 py-10 text-center text-sm text-ink-400">
                        Chưa có kết quả — chọn test cases và bấm “Run Batch”.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function ResultDetail({ r }: { r: ExecutionResult }) {
  const t = r.tiers;
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wide text-ink-600">Assertion 3 tầng</h4>
        <TierCard index={1} title="HTTP Status" passed={t.http_status.passed}>
          <div className="flex flex-wrap gap-4 font-mono text-xs">
            <span>expected: <b className="text-ink-900">{t.http_status.expected}</b></span>
            <span>actual: <b className={t.http_status.passed ? 'text-emerald-700' : 'text-rose-700'}>{t.http_status.actual}</b></span>
          </div>
        </TierCard>
        <TierCard index={2} title="Response Schema" passed={t.response_schema.passed}>
          {t.response_schema.passed ? (
            <div className="text-xs text-emerald-700">Response khớp JSON Schema của endpoint.</div>
          ) : (
            <ul className="list-disc space-y-1 pl-4 font-mono text-[11.5px] text-rose-700">
              {t.response_schema.errors.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          )}
        </TierCard>
        <TierCard index={3} title="Business State" passed={t.business_state.passed}>
          <div className="text-xs text-ink-700">{t.business_state.detail}</div>
        </TierCard>
        <div className="rounded-lg border border-ink-200 bg-white p-3">
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-ink-600">
            <Trash2 size={13} />
            Teardown
            <span className={`rounded px-1.5 py-0.5 text-[10px] ${
              r.teardown_status === 'CLEANED' ? 'bg-emerald-100 text-emerald-700'
              : r.teardown_status === 'FAILED' ? 'bg-rose-100 text-rose-700'
              : 'bg-ink-100 text-ink-600'
            }`}>{r.teardown_status}</span>
          </div>
          <div className="text-xs text-ink-600">{r.teardown_detail || 'Không có thông tin teardown.'}</div>
        </div>
      </div>
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wide text-ink-600">Request / Response</h4>
        <div>
          <div className="mb-1 text-[11px] font-semibold text-ink-500">request_sent</div>
          <JsonViewer value={r.request_sent ?? {}} maxHeight={200} />
        </div>
        <div>
          <div className="mb-1 text-[11px] font-semibold text-ink-500">response_received</div>
          <JsonViewer value={r.response_received ?? {}} maxHeight={200} />
        </div>
      </div>
    </div>
  );
}

function TierCard({ index, title, passed, children }: { index: number; title: string; passed: boolean; children: React.ReactNode }) {
  return (
    <div className={`rounded-lg border p-3 ${passed ? 'border-emerald-200 bg-emerald-50/50' : 'border-rose-200 bg-rose-50/50'}`}>
      <div className="mb-2 flex items-center gap-2">
        <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white ${passed ? 'bg-emerald-500' : 'bg-rose-500'}`}>{index}</span>
        <span className="text-xs font-semibold text-ink-800">Tầng {index} · {title}</span>
        <span className={`ml-auto text-[11px] font-bold uppercase ${passed ? 'text-emerald-700' : 'text-rose-700'}`}>{passed ? 'PASS' : 'FAIL'}</span>
      </div>
      {children}
    </div>
  );
}

function Kpi({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: string; tone?: 'emerald' | 'rose' | 'orange' }) {
  const color = tone === 'emerald' ? 'text-emerald-600' : tone === 'rose' ? 'text-rose-600' : tone === 'orange' ? 'text-orange-500' : 'text-ink-900';
  return (
    <div className="card p-4">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
        <span className={color}>{icon}</span> {label}
      </div>
      <div className={`mt-1 text-2xl font-bold ${color}`}>{value}</div>
    </div>
  );
}

function CoverageBar({ label, pct, color }: { label: string; pct: number; color: string }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="font-semibold text-ink-700">{label}</span>
        <span className="font-mono text-sm font-bold text-ink-900">{pct.toFixed(1)}%</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-ink-100">
        <div className={`h-full rounded-full transition-all duration-700 ${color}`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
    </div>
  );
}

function DonutChart({ pass, fail, error }: { pass: number; fail: number; error: number }) {
  const total = pass + fail + error;
  const r = 54;
  const c = 2 * Math.PI * r;
  const segs = [
    { v: pass, color: '#10b981' },
    { v: fail, color: '#f43f5e' },
    { v: error, color: '#fb923c' },
  ];
  let offset = 0;
  const rate = total ? Math.round((pass / total) * 100) : 0;
  return (
    <div className="relative h-40 w-40">
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
        <circle cx="70" cy="70" r={r} fill="none" stroke="#e5e7eb" strokeWidth="14" />
        {total > 0 &&
          segs.map((s, i) => {
            if (!s.v) return null;
            const len = (s.v / total) * c;
            const el = (
              <circle
                key={i}
                cx="70"
                cy="70"
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth="14"
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
              />
            );
            offset += len;
            return el;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold text-ink-900">{rate}%</span>
        <span className="text-[11px] font-medium text-ink-500">Pass rate</span>
      </div>
    </div>
  );
}

function LegendRow({ color, label, value, total }: { color: string; label: string; value: number; total: number }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <span className={`h-2.5 w-2.5 rounded-full ${color}`} />
      <span className="font-semibold text-ink-600">{label}</span>
      <span className="ml-auto font-mono text-ink-800">{value}</span>
      <span className="w-10 text-right text-ink-400">{pct}%</span>
    </div>
  );
}

function TierSummary({ title, passed, total }: { title: string; passed: number; total: number }) {
  const pct = total ? Math.round((passed / total) * 100) : 0;
  const ok = total > 0 && passed === total;
  return (
    <div className={`rounded-lg border p-3 ${ok ? 'border-emerald-200 bg-emerald-50/60' : 'border-ink-200 bg-ink-50/60'}`}>
      <div className="text-[11px] font-semibold text-ink-600">{title}</div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className={`text-2xl font-bold ${ok ? 'text-emerald-600' : 'text-ink-900'}`}>{pct}%</span>
        <span className="text-xs text-ink-500">({passed}/{total} pass)</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-200">
        <div className={`h-full ${ok ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
