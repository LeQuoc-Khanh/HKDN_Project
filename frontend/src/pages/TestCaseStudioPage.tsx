import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckSquare,
  Edit3,
  Loader2,
  Play,
  ShieldCheck,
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
  TestType,
  ValidationStatus,
} from "../types/contracts";

interface Props {
  endpoints: EndpointSpec[];
  tests: DeclarativeTestSpec[];
  validating: boolean;
  running: boolean;
  onValidateTests: (ids: string[]) => Promise<void>;
  onUpdateTest: (testId: string, spec: DeclarativeTestSpec) => Promise<void>;
  onDeleteTest: (testId: string) => Promise<void>;
  onBulkDeleteTests: (ids: string[]) => Promise<void>;
  onRunTests: (ids: string[]) => Promise<void>;
}

export function TestCaseStudioPage({
  endpoints,
  tests,
  validating,
  running,
  onValidateTests,
  onUpdateTest,
  onDeleteTest,
  onBulkDeleteTests,
  onRunTests,
}: Props) {
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [endpointFilter, setEndpointFilter] = useState<string>("ALL");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<DeclarativeTestSpec | null>(null);
  const [editJson, setEditJson] = useState<string>("");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const epMap = useMemo(
    () => new Map(endpoints.map((e) => [e.endpoint_id, e])),
    [endpoints]
  );

  const stats = useMemo(() => {
    return {
      total: tests.length,
      valid: tests.filter((t) => t.validation_status === "Valid").length,
      warning: tests.filter((t) => t.validation_status === "Warning").length,
      invalid: tests.filter((t) => t.validation_status === "Invalid Schema").length,
    };
  }, [tests]);

  const filtered = useMemo(() => {
    return tests.filter((t) => {
      if (typeFilter !== "ALL" && t.test_type !== typeFilter) return false;
      if (statusFilter !== "ALL" && t.validation_status !== statusFilter) return false;
      if (endpointFilter !== "ALL" && t.endpoint_id !== endpointFilter) return false;
      return true;
    });
  }, [tests, typeFilter, statusFilter, endpointFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedIds.size === filtered.length && filtered.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((t) => t.test_id)));
    }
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
      : filtered.map((t) => t.test_id);

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Tổng Test Cases</div>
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

      {/* Filter & Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleAll}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {selectedIds.size === filtered.length && filtered.length > 0 ? (
              <CheckSquare className="h-3.5 w-3.5 text-indigo-600" />
            ) : (
              <Square className="h-3.5 w-3.5" />
            )}
            Chọn ({selectedIds.size})
          </button>

          <select
            value={endpointFilter}
            onChange={(e) => {setSelectedIds(new Set()); setEndpointFilter(e.target.value);}}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="ALL">Tất cả Endpoints</option>
            {endpoints.map((ep) => (
              <option key={ep.endpoint_id} value={ep.endpoint_id}>
                {ep.method} {ep.path}
              </option>
            ))}
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {setSelectedIds(new Set()); setTypeFilter(e.target.value as TestType | "ALL");}}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="ALL">Mọi loại test</option>
            <option value="positive">Positive</option>
            <option value="boundary">Boundary</option>
            <option value="negative">Negative</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {setSelectedIds(new Set()); setStatusFilter(e.target.value as ValidationStatus | "ALL");}}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="ALL">Mọi trạng thái Gate</option>
            <option value="Valid">Valid (Ready)</option>
            <option value="Warning">Warning</option>
            <option value="Invalid Schema">Invalid Schema</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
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
            disabled={validating || activeIds.length === 0}
            onClick={() => onValidateTests(activeIds)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            {validating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            Chạy Validation Gate ({activeIds.length})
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
            {running ? "Đang chạy trên V1..." : `Chạy trên Backend V1 (${activeIds.length})`}
          </button>
        </div>
      </div>

      {/* Test Cases List */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">
            Chưa có test case nào khớp bộ lọc. Hãy sang tab <strong>API Explorer</strong> để AI sinh test case.
          </div>
        ) : (
          filtered.map((tc) => {
            const ep = epMap.get(tc.endpoint_id);
            const isSelected = selectedIds.has(tc.test_id);
            return (
              <div
                key={tc.test_id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-indigo-200"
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
                        <MethodBadge method={tc.request.method} />
                        <span className="font-mono text-xs font-semibold text-slate-800">
                          {tc.request.path}
                        </span>
                        <TestTypeBadge type={tc.test_type} />
                        <ValidationBadge status={tc.validation_status} />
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
                        {tc.operation_id && (
                          <span>
                            Op: <code className="text-slate-700">{tc.operation_id}</code>
                          </span>
                        )}
                        <span>
                          Field: <code className="text-slate-700">{tc.field_path}</code>
                        </span>
                        <span>
                          Prerequisites: <strong>{tc.prerequisites.length}</strong> bước
                        </span>
                        <span>
                          Teardown:{" "}
                          <strong>{tc.teardown ? `${tc.teardown.method} ${tc.teardown.path}` : "Không"}</strong>
                        </span>
                        {ep && (
                          <span>
                            Hash: <code className="text-slate-600">{tc.rule_hash.slice(0, 10)}</code>
                          </span>
                        )}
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
