import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  Loader2,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  MethodBadge,
  TestTypeBadge,
  ValidationBadge,
} from "../components/Badges";
import type {
  DeclarativeTestSpec,
  EndpointSpec,
  ReviewVerdict,
  SrsTestCoverageResponse,
  TestCaseReviewItem,
  TestReviewResponse,
  TestType,
  ValidationStatus,
} from "../types/contracts";

interface Props {
  endpoints: EndpointSpec[];
  tests: DeclarativeTestSpec[];
  srsCoverage: SrsTestCoverageResponse | null;
  reviewResult: TestReviewResponse | null;
  generating: boolean;
  validating: boolean;
  reviewing: boolean;
  exporting: boolean;
  running: boolean;
  onRegenerateFullSrs: () => Promise<void>;
  onValidateTests: (ids: string[]) => Promise<void>;
  onReviewTests: (ids: string[]) => Promise<void>;
  onExportPlaywright: (ids: string[]) => Promise<void>;
  onUpdateTest: (testId: string, spec: DeclarativeTestSpec) => Promise<void>;
  onDeleteTest: (testId: string) => Promise<void>;
  onBulkDeleteTests: (ids: string[]) => Promise<void>;
  onRunTests: (ids: string[]) => Promise<void>;
}

const VERDICT_BADGE: Record<ReviewVerdict, { cls: string; label: string }> = {
  APPROVED: {
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    label: "QA APPROVED",
  },
  NEEDS_REVISION: {
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    label: "NEEDS REVISION",
  },
  REJECTED: {
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    label: "REJECTED",
  },
};

export function TestCaseStudioPage({
  endpoints,
  tests,
  srsCoverage,
  reviewResult,
  generating,
  validating,
  reviewing,
  exporting,
  running,
  onRegenerateFullSrs,
  onValidateTests,
  onReviewTests,
  onExportPlaywright,
  onUpdateTest,
  onDeleteTest,
  onBulkDeleteTests,
  onRunTests,
}: Props) {
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [reqFilter, setReqFilter] = useState<string>("ALL");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Per-API test_type filter: { [endpoint_id]: "ALL" | "positive" | "boundary" | "negative" }
  const [perApiTypeFilter, setPerApiTypeFilter] = useState<Record<string, TestType | "ALL">>({});
  // Track collapsed API groups (expanded by default!)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  const [editing, setEditing] = useState<DeclarativeTestSpec | null>(null);
  const [editJson, setEditJson] = useState<string>("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const epMap = useMemo(
    () => new Map(endpoints.map((e) => [e.endpoint_id, e])),
    [endpoints]
  );

  const reviewMap = useMemo(() => {
    const m = new Map<string, TestCaseReviewItem>();
    for (const item of reviewResult?.items || []) {
      m.set(item.test_id, item);
    }
    return m;
  }, [reviewResult]);

  const stats = useMemo(() => {
    return {
      total: tests.length,
      valid: tests.filter((t) => t.validation_status === "Valid").length,
      warning: tests.filter((t) => t.validation_status === "Warning").length,
      invalid: tests.filter((t) => t.validation_status === "Invalid Schema").length,
    };
  }, [tests]);

  // Group tests by API endpoint (preserving Swagger endpoint order)
  const reqMatchedTestIds = useMemo(() => {
    if (reqFilter === "ALL" || !srsCoverage) return null;
    const item = srsCoverage.items.find((i) => i.req_id === reqFilter);
    return item ? new Set(item.test_ids) : new Set<string>();
  }, [reqFilter, srsCoverage]);

  const apiGroups = useMemo(() => {
    const byEp = new Map<string, DeclarativeTestSpec[]>();
    for (const tc of tests) {
      if (statusFilter !== "ALL" && tc.validation_status !== statusFilter) continue;
      if (reqMatchedTestIds && !reqMatchedTestIds.has(tc.test_id)) continue;
      const list = byEp.get(tc.endpoint_id) || [];
      list.push(tc);
      byEp.set(tc.endpoint_id, list);
    }

    const orderedKeys: string[] = [];
    for (const ep of endpoints) {
      if (byEp.has(ep.endpoint_id)) orderedKeys.push(ep.endpoint_id);
    }
    for (const key of byEp.keys()) {
      if (!orderedKeys.includes(key)) orderedKeys.push(key);
    }

    return orderedKeys.map((epId) => {
      const allInGroup = byEp.get(epId) || [];
      const ep = epMap.get(epId);
      const localFilter = perApiTypeFilter[epId] || "ALL";
      const visibleTests =
        localFilter === "ALL"
          ? allInGroup
          : allInGroup.filter((t) => t.test_type === localFilter);

      return {
        endpointId: epId,
        endpoint: ep,
        method: ep?.method || allInGroup[0]?.request.method || "GET",
        path: ep?.path || allInGroup[0]?.request.path || epId,
        summary: ep?.summary || "",
        allTests: allInGroup,
        visibleTests,
        localFilter,
        counts: {
          all: allInGroup.length,
          positive: allInGroup.filter((t) => t.test_type === "positive").length,
          boundary: allInGroup.filter((t) => t.test_type === "boundary").length,
          negative: allInGroup.filter((t) => t.test_type === "negative").length,
        },
      };
    });
  }, [tests, endpoints, epMap, statusFilter, perApiTypeFilter, reqMatchedTestIds]);

  const allVisibleTests = useMemo(
    () => apiGroups.flatMap((g) => g.visibleTests),
    [apiGroups]
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = () => {
    if (selectedIds.size === allVisibleTests.length && allVisibleTests.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allVisibleTests.map((t) => t.test_id)));
    }
  };

  const toggleSelectGroup = (groupTests: DeclarativeTestSpec[]) => {
    const ids = groupTests.map((t) => t.test_id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const toggleCollapseGroup = (epId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(epId)) next.delete(epId);
      else next.add(epId);
      return next;
    });
  };

  const openEditor = (test: DeclarativeTestSpec) => {
    setEditing(test);
    setEditJson(JSON.stringify(test, null, 2));
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    try {
      const parsed = JSON.parse(editJson) as DeclarativeTestSpec;
      setSaving(true);
      setEditError(null);
      await onUpdateTest(editing.test_id, parsed);
      setEditing(null);
    } catch (err: any) {
      setEditError(err?.message || "JSON không hợp lệ");
    } finally {
      setSaving(false);
    }
  };

  const activeIds =
    selectedIds.size > 0
      ? Array.from(selectedIds)
      : allVisibleTests.map((t) => t.test_id);

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Tổng Test Cases ({apiGroups.length} APIs)
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{stats.total}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-xs">
          <div className="text-xs font-medium text-emerald-700">Valid (Ready)</div>
          <div className="mt-1 text-2xl font-bold text-emerald-800">{stats.valid}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 shadow-xs">
          <div className="text-xs font-medium text-amber-700">Warning (Review)</div>
          <div className="mt-1 text-2xl font-bold text-amber-800">{stats.warning}</div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 shadow-xs">
          <div className="text-xs font-medium text-rose-700">Invalid Schema</div>
          <div className="mt-1 text-2xl font-bold text-rose-800">{stats.invalid}</div>
        </div>
      </div>

      {/* Live SRS ↔ Test Case Coverage Tracker */}
      {srsCoverage && (
        <div
          className={`rounded-xl border p-4 shadow-xs ${
            srsCoverage.srs_test_coverage_pct >= 100
              ? "border-emerald-200 bg-emerald-50/50"
              : "border-amber-200 bg-amber-50/50"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <CheckCircle2
                className={`h-4 w-4 ${
                  srsCoverage.srs_test_coverage_pct >= 100
                    ? "text-emerald-600"
                    : "text-amber-600"
                }`}
              />
              <span className="text-sm font-bold text-slate-900">
                Độ phủ SRS bởi Test Case: {srsCoverage.covered_requirements}/
                {srsCoverage.applicable_requirements} yêu cầu khả thi (
                {srsCoverage.srs_test_coverage_pct}%)
              </span>
              <span className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                {srsCoverage.srs_name}
              </span>
              {srsCoverage.missing_in_swagger > 0 && (
                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                  {srsCoverage.missing_in_swagger} chưa có API trong Swagger
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {reqFilter !== "ALL" && (
                <button
                  type="button"
                  onClick={() => setReqFilter("ALL")}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Bỏ lọc {reqFilter}
                </button>
              )}
              {srsCoverage.uncovered_req_ids.length > 0 && (
                <button
                  type="button"
                  disabled={generating}
                  onClick={onRegenerateFullSrs}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {generating ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3" />
                  )}
                  Ép AI sinh bù {srsCoverage.uncovered_req_ids.length} yêu cầu SRS
                </button>
              )}
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {srsCoverage.items.map((item) => {
              const isSelected = reqFilter === item.req_id;
              const isMissingSwagger = item.swagger_status === "MISSING_IN_SWAGGER";
              const cls = isMissingSwagger
                ? "border-rose-200 bg-rose-50 text-rose-700"
                : item.covered_by_tests
                ? isSelected
                  ? "border-indigo-600 bg-indigo-600 text-white"
                  : "border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-100"
                : isSelected
                ? "border-amber-600 bg-amber-600 text-white"
                : "border-amber-300 bg-amber-100 text-amber-900 hover:bg-amber-200";
              return (
                <button
                  key={item.req_id}
                  type="button"
                  disabled={isMissingSwagger}
                  onClick={() =>
                    setReqFilter((cur) => (cur === item.req_id ? "ALL" : item.req_id))
                  }
                  title={`${item.req_id}: ${item.title} (${
                    isMissingSwagger
                      ? "Chưa có endpoint trong Swagger"
                      : `${item.test_count} test case`
                  })`}
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold transition ${cls}`}
                >
                  {item.req_id}{" "}
                  {isMissingSwagger
                    ? "⚠ Thiếu API"
                    : item.covered_by_tests
                    ? `✓ (${item.test_count})`
                    : "✗ (0)"}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* QA Senior Review Summary Banner (SKILL: qa-senior-reviewer) */}
      {reviewResult && (
        <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-violet-700" />
              <span className="text-sm font-bold text-violet-900">
                QA Senior Review Report — Điểm TB: {reviewResult.average_score}/100
              </span>
              <span className="rounded border border-violet-200 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-700">
                SKILL: {reviewResult.skill_used}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-emerald-800">
                Approved: {reviewResult.approved}
              </span>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-amber-800">
                Needs Revision: {reviewResult.needs_revision}
              </span>
              <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-rose-800">
                Rejected: {reviewResult.rejected}
              </span>
            </div>
          </div>
          {reviewResult.suite_gaps.length > 0 && (
            <div className="mt-2.5 text-xs text-violet-900">
              <div className="font-semibold">Khoảng trống bộ test (Suite Gaps):</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {reviewResult.suite_gaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Global Filter & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleAllVisible}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {selectedIds.size === allVisibleTests.length && allVisibleTests.length > 0 ? (
              <CheckSquare className="h-3.5 w-3.5 text-indigo-600" />
            ) : (
              <Square className="h-3.5 w-3.5" />
            )}
            Chọn ({selectedIds.size})
          </button>

          <select
            value={statusFilter}
            onChange={(e) => {
              setSelectedIds(new Set());
              setStatusFilter(e.target.value as ValidationStatus | "ALL");
            }}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="ALL">Mọi trạng thái Gate</option>
            <option value="Valid">Valid (Ready)</option>
            <option value="Warning">Warning</option>
            <option value="Invalid Schema">Invalid Schema</option>
          </select>

          <button
            type="button"
            onClick={() => setCollapsedGroups(new Set())}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
          >
            Mở tất cả API
          </button>
          <button
            type="button"
            onClick={() =>
              setCollapsedGroups(new Set(apiGroups.map((g) => g.endpointId)))
            }
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
          >
            Thu gọn tất cả
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={activeIds.length === 0}
            onClick={async () => {
              if (
                window.confirm(
                  `Bạn có chắc muốn xóa ${activeIds.length} test cases đang chọn/hiển thị không?`
                )
              ) {
                await onBulkDeleteTests(activeIds);
                setSelectedIds(new Set());
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Xóa ({activeIds.length})
          </button>

          <button
            type="button"
            disabled={exporting || activeIds.length === 0}
            onClick={() => onExportPlaywright(activeIds)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
            title="Tải file Playwright Test Script (.spec.ts) để maintain và chạy ở local"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            Tải Playwright (.spec.ts)
          </button>

          <button
            type="button"
            disabled={reviewing || activeIds.length === 0}
            onClick={() => onReviewTests(activeIds)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 disabled:opacity-50"
            title="Gọi AI đóng vai QA Senior (SKILL: qa-senior-reviewer) đánh giá chất lượng test cases"
          >
            {reviewing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Award className="h-3.5 w-3.5" />
            )}
            {reviewing ? "QA Senior đang review..." : `QA Senior Review (${activeIds.length})`}
          </button>

          <button
            type="button"
            disabled={validating || activeIds.length === 0}
            onClick={() => onValidateTests(activeIds)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            {validating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            Validation Gate ({activeIds.length})
          </button>

          <button
            type="button"
            disabled={running || activeIds.length === 0}
            onClick={() => onRunTests(activeIds)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
          >
            {running ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            {running ? "Đang chạy trên V1..." : `Chạy Backend V1 (${activeIds.length})`}
          </button>
        </div>
      </div>

      {/* Grouped by API Endpoint */}
      <div className="space-y-4">
        {apiGroups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">
            Chưa có test case nào khớp bộ lọc. Hãy sang tab <strong>API Explorer</strong> để AI sinh test case.
          </div>
        ) : (
          apiGroups.map((group) => {
            const isCollapsed = collapsedGroups.has(group.endpointId);
            const allGroupSelected =
              group.visibleTests.length > 0 &&
              group.visibleTests.every((t) => selectedIds.has(t.test_id));

            return (
              <div
                key={group.endpointId}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs"
              >
                {/* API Group Header with Per-API Type Filter Pills */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSelectGroup(group.visibleTests)}
                      className="text-slate-400 hover:text-indigo-600"
                      title="Chọn tất cả test của API này"
                    >
                      {allGroupSelected ? (
                        <CheckSquare className="h-4 w-4 text-indigo-600" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleCollapseGroup(group.endpointId)}
                      className="flex items-center gap-2 text-left"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="h-4 w-4 text-slate-500" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-500" />
                      )}
                      <MethodBadge method={group.method} />
                      <span className="font-mono text-sm font-bold text-slate-900">
                        {group.path}
                      </span>
                      {group.summary && (
                        <span className="hidden text-xs text-slate-500 md:inline">
                          — {group.summary}
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Per-API Test Type Filter Pills + Per-API Playwright Export */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: "ALL", label: `Tất cả (${group.counts.all})` },
                        { key: "positive", label: `Positive (${group.counts.positive})` },
                        { key: "boundary", label: `Boundary (${group.counts.boundary})` },
                        { key: "negative", label: `Negative (${group.counts.negative})` },
                      ] as const
                    ).map((pill) => {
                      const active = group.localFilter === pill.key;
                      return (
                        <button
                          key={pill.key}
                          type="button"
                          onClick={() =>
                            setPerApiTypeFilter((prev) => ({
                              ...prev,
                              [group.endpointId]: pill.key,
                            }))
                          }
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                            active
                              ? "bg-indigo-600 text-white shadow-xs"
                              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {pill.label}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      disabled={exporting || group.visibleTests.length === 0}
                      onClick={() =>
                        onExportPlaywright(group.visibleTests.map((t) => t.test_id))
                      }
                      className="ml-1 inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50"
                      title="Tải Playwright script riêng cho API này"
                    >
                      <Download className="h-3 w-3" /> .spec.ts
                    </button>
                  </div>
                </div>

                {/* Group Test Cases Body */}
                {!isCollapsed && (
                  <div className="divide-y divide-slate-100">
                    {group.visibleTests.length === 0 ? (
                      <div className="p-5 text-center text-xs text-slate-400">
                        Không có test case loại <strong>{group.localFilter}</strong> trong API này.
                      </div>
                    ) : (
                      group.visibleTests.map((tc) => {
                        const isSelected = selectedIds.has(tc.test_id);
                        const review = reviewMap.get(tc.test_id);
                        const verdictCfg = review ? VERDICT_BADGE[review.verdict] : null;

                        return (
                          <div
                            key={tc.test_id}
                            className="p-4 transition hover:bg-slate-50/60"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-start gap-3">
                                <button
                                  type="button"
                                  onClick={() => toggleSelect(tc.test_id)}
                                  className="mt-0.5 text-slate-400 hover:text-indigo-600"
                                >
                                  {isSelected ? (
                                    <CheckSquare className="h-4 w-4 text-indigo-600" />
                                  ) : (
                                    <Square className="h-4 w-4" />
                                  )}
                                </button>
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <TestTypeBadge type={tc.test_type} />
                                    <ValidationBadge status={tc.validation_status} />
                                    {verdictCfg && review && (
                                      <span
                                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${verdictCfg.cls}`}
                                      >
                                        {verdictCfg.label} · {review.quality_score}/100
                                      </span>
                                    )}
                                    {tc.requirement_id && (
                                      <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                                        {tc.requirement_id}
                                      </span>
                                    )}
                                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                                      Expect HTTP {tc.assertions.expected_status}
                                    </span>
                                  </div>
                                  <h4 className="mt-1.5 text-sm font-semibold text-slate-900">
                                    {tc.title}
                                  </h4>
                                  <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                                    <span className="font-mono text-slate-600">
                                      {tc.request.method} {tc.request.path}
                                    </span>
                                    <span>
                                      Field: <code className="text-slate-700">{tc.field_path}</code>
                                    </span>
                                    <span>
                                      Prerequisites: <strong>{tc.prerequisites.length}</strong> bước
                                    </span>
                                    <span>
                                      Teardown:{" "}
                                      <strong>
                                        {tc.teardown
                                          ? `${tc.teardown.method} ${tc.teardown.path}`
                                          : "Không"}
                                      </strong>
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditor(tc)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Edit3 className="h-3.5 w-3.5" /> Sửa JSON
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteTest(tc.test_id)}
                                  className="inline-flex items-center rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                                  title="Xóa test case"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {tc.validation_errors.length > 0 && (
                              <div
                                className={`mt-3 rounded-lg border p-2.5 text-xs ${
                                  tc.validation_status === "Invalid Schema"
                                    ? "border-rose-200 bg-rose-50 text-rose-800"
                                    : "border-amber-200 bg-amber-50 text-amber-800"
                                }`}
                              >
                                <div className="mb-1 flex items-center gap-1.5 font-semibold">
                                  <AlertTriangle className="h-3.5 w-3.5" /> Static Validation Gate Notes:
                                </div>
                                <ul className="list-disc space-y-0.5 pl-5">
                                  {tc.validation_errors.map((err, i) => (
                                    <li key={i}>{err}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {review && (review.issues.length > 0 || review.suggestions.length > 0) && (
                              <div className="mt-2.5 rounded-lg border border-violet-200 bg-violet-50/50 p-2.5 text-xs text-violet-900">
                                <div className="mb-1 font-semibold">
                                  QA Senior Review ({review.verdict} — {review.quality_score}/100):
                                </div>
                                {review.issues.length > 0 && (
                                  <ul className="list-disc space-y-0.5 pl-5 text-rose-800">
                                    {review.issues.map((iss, i) => (
                                      <li key={i}>{iss}</li>
                                    ))}
                                  </ul>
                                )}
                                {review.suggestions.length > 0 && (
                                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-violet-800">
                                    {review.suggestions.map((sug, i) => (
                                      <li key={i}>Gợi ý: {sug}</li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Chỉnh sửa Declarative Test Spec (JSON)
                </h3>
                <p className="text-xs text-slate-500">
                  Sau khi lưu, hệ thống tự động chạy lại Static Validation Gate để cập nhật trạng thái.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-5">
              {editError && (
                <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                  {editError}
                </div>
              )}
              <textarea
                rows={20}
                value={editJson}
                onChange={(e) => setEditJson(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveEdit}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Lưu & Re-Validate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
