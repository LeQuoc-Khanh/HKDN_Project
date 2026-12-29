import { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  Play,
  XCircle,
} from "lucide-react";
import {
  FailureCategoryBadge,
  RunStatusBadge,
  TeardownBadge,
} from "../components/Badges";
import type {
  DeclarativeTestSpec,
  RunBatchSummary,
  RunExecuteResponse,
} from "../types/contracts";

interface Props {
  targetBaseUrl: string;
  onChangeTargetBaseUrl: (url: string) => void;
  runBatches: RunBatchSummary[];
  activeRun: RunExecuteResponse | null;
  tests: DeclarativeTestSpec[];
  running: boolean;
  onSelectBatch: (batchId: string) => void;
  onRunAllTests: () => Promise<void>;
}

export function ExecutionDashboardPage({
  targetBaseUrl,
  onChangeTargetBaseUrl,
  runBatches,
  activeRun,
  tests,
  running,
  onSelectBatch,
  onRunAllTests,
}: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const testMap = useMemo(
    () => new Map(tests.map((t) => [t.test_id, t])),
    [tests]
  );

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const summary = activeRun?.summary;

  return (
    <div className="space-y-5">
      {/* Control Bar */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-1 flex-wrap items-end gap-3">
          <div className="min-w-[260px] flex-1">
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Target Backend V1 URL
            </label>
            <input
              type="url"
              value={targetBaseUrl}
              onChange={(e) => onChangeTargetBaseUrl(e.target.value)}
              placeholder="https://minishop.ivshcm.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {runBatches.length > 0 && (
            <div className="min-w-[220px]">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Lịch sử Run Batches
              </label>
              <select
                value={activeRun?.run_batch_id || ""}
                onChange={(e) => onSelectBatch(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                {runBatches.map((b) => (
                  <option key={b.run_batch_id} value={b.run_batch_id}>
                    {b.run_batch_id} ({b.passed}/{b.total} PASS)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={running || tests.length === 0}
          onClick={onRunAllTests}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {running ? "Đang thực thi..." : `Chạy toàn bộ (${tests.length} tests)`}
        </button>
      </div>

      {/* KPI & Coverage Cards */}
      {summary ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-7">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs text-slate-500">Total Executed</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">{summary.total}</div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs">
            <div className="text-xs text-emerald-700">Passed</div>
            <div className="mt-1 text-2xl font-bold text-emerald-800">{summary.passed}</div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 shadow-xs">
            <div className="text-xs text-rose-700">Unexpected Fail</div>
            <div className="mt-1 text-2xl font-bold text-rose-800">{summary.failed}</div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 shadow-xs">
            <div className="text-xs text-amber-800">Setup Errors</div>
            <div className="mt-1 text-2xl font-bold text-amber-900">
              {summary.setup_errors ?? summary.errors}
            </div>
          </div>
          <div className="rounded-xl border border-teal-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs text-teal-700">
              <span>Executable Rate</span>
              <span className="font-bold">
                {summary.executable_test_rate_pct ?? 0}%
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-teal-100">
              <div
                className="h-full rounded-full bg-teal-600 transition-all"
                style={{
                  width: `${Math.min(100, summary.executable_test_rate_pct ?? 0)}%`,
                }}
              />
            </div>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs text-indigo-700">
              <span>Endpoint Coverage</span>
              <span className="font-bold">{summary.endpoint_coverage_pct}%</span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-indigo-100">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all"
                style={{ width: `${Math.min(100, summary.endpoint_coverage_pct)}%` }}
              />
            </div>
          </div>
          <div className="rounded-xl border border-violet-200 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs text-violet-700">
              <span>Method Coverage</span>
              <span className="font-bold">{summary.method_coverage_pct}%</span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-violet-100">
              <div
                className="h-full rounded-full bg-violet-600 transition-all"
                style={{ width: `${Math.min(100, summary.method_coverage_pct)}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">
          Chưa có kết quả thực thi nào. Bấm <strong>Chạy toàn bộ</strong> hoặc chọn test từ{" "}
          <strong>AI Test Case Studio</strong> để chạy trên Backend V1.
        </div>
      )}

      {/* Results Table with 3-Tier Assertion Breakdown */}
      {activeRun && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Batch: <code className="text-slate-800">{activeRun.run_batch_id}</code> — 3-Tier Assertion Results
          </div>

          <div className="divide-y divide-slate-100">
            {activeRun.results.map((res, idx) => {
              const rowKey = `${res.test_id}_${idx}`;
              const isOpen = expanded.has(rowKey);
              const tc = testMap.get(res.test_id);
              const t1 = res.tiers.http_status;
              const t2 = res.tiers.response_schema;
              const t3 = res.tiers.business_state;

              return (
                <div key={rowKey} className="text-sm">
                  <div
                    onClick={() => toggleExpand(rowKey)}
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <RunStatusBadge status={res.overall_status} />
                      <FailureCategoryBadge category={res.failure_category} />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900">
                          {tc?.title || res.test_id}
                        </div>
                        <div className="truncate font-mono text-[11px] text-slate-500">
                          {res.request_sent?.method || tc?.request.method}{" "}
                          {res.request_sent?.url || tc?.request.path}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <TierPill label={`T1 HTTP ${t1.actual ?? "-"}/${t1.expected}`} passed={t1.passed} />
                      <TierPill label="T2 Schema" passed={t2.passed} />
                      <TierPill label="T3 Business" passed={t3.passed} />
                      <TeardownBadge status={res.teardown_status} />
                      <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-500">
                        <Clock className="h-3 w-3" /> {res.latency_ms}ms
                      </span>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="space-y-4 border-t border-slate-100 bg-slate-50/70 px-5 py-4">
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                        <div className="rounded-lg border border-slate-200 bg-white p-3">
                          <div className="text-xs font-bold text-slate-700">
                            Tier 1: HTTP Status
                          </div>
                          <div className="mt-1 text-xs text-slate-600">
                            Expected: <strong>{t1.expected}</strong> | Actual:{" "}
                            <strong>{t1.actual ?? "N/A"}</strong>
                          </div>
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-white p-3">
                          <div className="text-xs font-bold text-slate-700">
                            Tier 2: Response Schema
                          </div>
                          {t2.errors.length === 0 ? (
                            <div className="mt-1 text-xs text-emerald-700">
                              Khớp 100% OpenAPI Response Schema
                            </div>
                          ) : (
                            <ul className="mt-1 list-disc pl-4 text-xs text-rose-700">
                              {t2.errors.map((e, i) => (
                                <li key={i}>{e}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div className="rounded-lg border border-slate-200 bg-white p-3">
                          <div className="text-xs font-bold text-slate-700">
                            Tier 3: Business State
                          </div>
                          <div
                            className={`mt-1 text-xs ${
                              t3.passed ? "text-emerald-700" : "text-rose-700"
                            }`}
                          >
                            {t3.detail}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div>
                          <div className="mb-1 text-xs font-semibold text-slate-600">
                            Request Sent
                          </div>
                          <pre className="max-h-56 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-100">
                            {JSON.stringify(res.request_sent, null, 2)}
                          </pre>
                        </div>
                        <div>
                          <div className="mb-1 text-xs font-semibold text-slate-600">
                            Response Received
                          </div>
                          <pre className="max-h-56 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-100">
                            {JSON.stringify(res.response_received, null, 2)}
                          </pre>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function TierPill({ label, passed }: { label: string; passed: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
        passed
          ? "bg-emerald-50 text-emerald-700"
          : "bg-rose-50 text-rose-700"
      }`}
    >
      {passed ? (
        <CheckCircle2 className="h-3 w-3" />
      ) : (
        <XCircle className="h-3 w-3" />
      )}
      {label}
    </span>
  );
}
