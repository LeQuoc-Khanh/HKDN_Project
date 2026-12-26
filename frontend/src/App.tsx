import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  Compass,
  FlaskConical,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { ApiExplorerPage } from "./pages/ApiExplorerPage";
import { ExecutionDashboardPage } from "./pages/ExecutionDashboardPage";
import { TestCaseStudioPage } from "./pages/TestCaseStudioPage";
import { api } from "./services/api";
import type {
  DeclarativeTestSpec,
  EndpointSpec,
  RunBatchSummary,
  RunExecuteResponse,
  SwaggerSpecSummary,
} from "./types/contracts";

type TabKey = "explorer" | "studio" | "dashboard";

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>("explorer");
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [specs, setSpecs] = useState<SwaggerSpecSummary[]>([]);
  const [activeSpecId, setActiveSpecId] = useState<string | null>(null);
  const [endpoints, setEndpoints] = useState<EndpointSpec[]>([]);
  const [tests, setTests] = useState<DeclarativeTestSpec[]>([]);
  const [runBatches, setRunBatches] = useState<RunBatchSummary[]>([]);
  const [activeRun, setActiveRun] = useState<RunExecuteResponse | null>(null);
  const [targetBaseUrl, setTargetBaseUrl] = useState("https://minishop.ivshcm.com");

  const [importing, setImporting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [validating, setValidating] = useState(false);
  const [running, setRunning] = useState(false);

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 4500);
  };

  const loadSpecData = useCallback(async (specId: string) => {
    const [eps, tcs] = await Promise.all([
      api.getSpecEndpoints(specId),
      api.listTests({ spec_id: specId }),
    ]);
    setEndpoints(eps);
    setTests(tcs);
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      await api.checkHealth();
      setBackendOnline(true);
      setErrorMsg(null);
      const [specList, batches] = await Promise.all([
        api.listSpecs(),
        api.listRuns(),
      ]);
      setSpecs(specList);
      setRunBatches(batches);
      if (specList.length > 0) {
        const latestSpecId = specList[0].spec_id;
        setActiveSpecId(latestSpecId);
        await loadSpecData(latestSpecId);
      }
      if (batches.length > 0) {
        const latestRun = await api.getRunBatch(batches[0].run_batch_id);
        setActiveRun(latestRun);
      }
    } catch (err: any) {
      setBackendOnline(false);
      setErrorMsg(
        `Không kết nối được Backend FastAPI (http://127.0.0.1:8000). Hãy chạy 'uvicorn app.main:app --reload' trong thư mục backend/. (${err?.message || ""})`
      );
    }
  }, [loadSpecData]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const handleSelectSpec = async (specId: string) => {
    setActiveSpecId(specId);
    setErrorMsg(null);
    try {
      await loadSpecData(specId);
    } catch (err: any) {
      setErrorMsg(err?.message || "Lỗi tải dữ liệu Swagger spec");
    }
  };

  const handleImportSwagger = async (payload: {
    source_type: "url" | "file";
    name: string;
    content: string;
  }) => {
    setImporting(true);
    setErrorMsg(null);
    try {
      const res = await api.importSwagger(payload);
      const specList = await api.listSpecs();
      setSpecs(specList);
      setActiveSpecId(res.spec_id);
      setEndpoints(res.endpoints);
      setTests([]);
      notify(`Đã import & parse thành công ${res.endpoints_count} endpoints!`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Import Swagger thất bại");
    } finally {
      setImporting(false);
    }
  };

  const handleGenerateTests = async (endpointIds: string[]) => {
    if (!activeSpecId) return;
    setGenerating(true);
    setErrorMsg(null);
    try {
      const created = await api.generateTests(activeSpecId, endpointIds);
      const allTests = await api.listTests({ spec_id: activeSpecId });
      setTests(allTests);
      setActiveTab("studio");
      notify(
        `AI đã sinh ${created.length} test cases và chạy qua Static Validation Gate!`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Sinh test bằng AI thất bại");
    } finally {
      setGenerating(false);
    }
  };

  const handleValidateTests = async (ids: string[]) => {
    setValidating(true);
    setErrorMsg(null);
    try {
      await api.validateTests(ids);
      if (activeSpecId) {
        setTests(await api.listTests({ spec_id: activeSpecId }));
      }
      notify(`Đã kiểm duyệt xong ${ids.length} test cases qua Validation Gate.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Chạy Validation Gate thất bại");
    } finally {
      setValidating(false);
    }
  };

  const handleUpdateTest = async (testId: string, spec: DeclarativeTestSpec) => {
    await api.updateTest(testId, spec);
    if (activeSpecId) {
      setTests(await api.listTests({ spec_id: activeSpecId }));
    }
    notify("Đã lưu và kiểm duyệt lại test case.");
  };

  const handleDeleteTest = async (testId: string) => {
    try {
      await api.deleteTest(testId);
      setTests((prev) => prev.filter((t) => t.test_id !== testId));
      notify("Đã xóa test case.");
    } catch (err: any) {
      setErrorMsg(err?.message || "Xóa test case thất bại");
    }
  };

  const handleBulkDeleteTests = async (ids: string[]) => {
    try {
      const res = await api.bulkDeleteTests(ids);
      const idSet = new Set(ids);
      setTests((prev) => prev.filter((t) => !idSet.has(t.test_id)));
      notify(`Đã xóa ${res.deleted_count} test cases.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Xóa hàng loạt thất bại");
    }
  };

  const handleRunTests = async (testIds: string[]) => {
    if (!activeSpecId) return;
    setRunning(true);
    setErrorMsg(null);
    try {
      const res = await api.executeRun({
        spec_id: activeSpecId,
        test_case_ids: testIds,
        target_base_url: targetBaseUrl,
      });
      setActiveRun(res);
      setRunBatches(await api.listRuns());
      setActiveTab("dashboard");
      notify(
        `Hoàn tất chạy ${res.summary.total} tests: ${res.summary.passed} PASS, ${res.summary.failed} FAIL, ${res.summary.errors} ERROR.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Thực thi test thất bại");
    } finally {
      setRunning(false);
    }
  };

  const handleSelectBatch = async (batchId: string) => {
    try {
      const res = await api.getRunBatch(batchId);
      setActiveRun(res);
    } catch (err: any) {
      setErrorMsg(err?.message || "Không tải được run batch");
    }
  };

  const navItems: { key: TabKey; label: string; sub: string; icon: any; count?: number }[] = [
    {
      key: "explorer",
      label: "API Explorer",
      sub: "Import & Parse Swagger",
      icon: Compass,
      count: endpoints.length,
    },
    {
      key: "studio",
      label: "AI Test Case Studio",
      sub: "Generate & Validation Gate",
      icon: FlaskConical,
      count: tests.length,
    },
    {
      key: "dashboard",
      label: "Execution Dashboard",
      sub: "Run Live & 3-Tier Report",
      icon: Activity,
      count: activeRun?.summary.total,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 lg:flex-row">
      {/* Sidebar */}
      <aside className="flex w-full flex-col border-b border-slate-800 bg-slate-950 text-slate-100 lg:w-64 lg:shrink-0 lg:border-r lg:border-b-0">
        <div className="flex items-center gap-2.5 border-b border-slate-800 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight">API Test Platform</div>
            <div className="text-[11px] text-slate-400">Generate · Validate · Execute</div>
          </div>
        </div>

        <nav className="flex flex-1 flex-row gap-1 overflow-x-auto p-3 lg:flex-col">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition ${
                  active
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-300 hover:bg-slate-900 hover:text-white"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <div>
                    <div className="text-xs font-semibold">{item.label}</div>
                    <div
                      className={`hidden text-[10px] lg:block ${
                        active ? "text-indigo-100" : "text-slate-400"
                      }`}
                    >
                      {item.sub}
                    </div>
                  </div>
                </div>
                {item.count !== undefined && item.count > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      active ? "bg-indigo-500 text-white" : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 px-4 py-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-slate-400">
              <span
                className={`h-2 w-2 rounded-full ${
                  backendOnline === true
                    ? "bg-emerald-400"
                    : backendOnline === false
                    ? "bg-rose-500"
                    : "bg-amber-400"
                }`}
              />
              Backend FastAPI
            </span>
            <button
              type="button"
              onClick={bootstrap}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              title="Làm mới kết nối"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-1 truncate text-[10px] text-slate-500">
            Target: {targetBaseUrl}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-5 lg:p-7">
        <div className="mx-auto max-w-7xl space-y-4">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                {activeTab === "explorer" && "API Explorer"}
                {activeTab === "studio" && "AI Test Case Studio"}
                {activeTab === "dashboard" && "Execution Dashboard"}
              </h1>
              <p className="text-xs text-slate-500">
                {activeTab === "explorer" &&
                  "Import Swagger V1, kiểm tra schema/rules và chọn endpoints để AI sinh Declarative Test Spec."}
                {activeTab === "studio" &&
                  "Duyệt test case qua Static Validation Gate (Valid / Warning / Invalid Schema), sửa JSON và đẩy chạy thật."}
                {activeTab === "dashboard" &&
                  "Theo dõi kết quả thực thi trên Backend V1 theo 3 tầng Assertion, Teardown và độ phủ (Coverage)."}
              </p>
            </div>
          </header>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div className="flex-1">{errorMsg}</div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="font-semibold text-rose-600 hover:underline"
              >
                Đóng
              </button>
            </div>
          )}

          {toastMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
              {toastMsg}
            </div>
          )}

          {activeTab === "explorer" && (
            <ApiExplorerPage
              specs={specs}
              activeSpecId={activeSpecId}
              endpoints={endpoints}
              importing={importing}
              generating={generating}
              onSelectSpec={handleSelectSpec}
              onImportSwagger={handleImportSwagger}
              onGenerateTests={handleGenerateTests}
            />
          )}

          {activeTab === "studio" && (
            <TestCaseStudioPage
              endpoints={endpoints}
              tests={tests}
              validating={validating}
              running={running}
              onValidateTests={handleValidateTests}
              onUpdateTest={handleUpdateTest}
              onDeleteTest={handleDeleteTest}
              onBulkDeleteTests={handleBulkDeleteTests}
              onRunTests={handleRunTests}
            />
          )}

          {activeTab === "dashboard" && (
            <ExecutionDashboardPage
              targetBaseUrl={targetBaseUrl}
              onChangeTargetBaseUrl={setTargetBaseUrl}
              runBatches={runBatches}
              activeRun={activeRun}
              tests={tests}
              running={running}
              onSelectBatch={handleSelectBatch}
              onRunAllTests={() =>
                handleRunTests(tests.map((t) => t.test_id))
              }
            />
          )}
        </div>
      </main>
    </div>
  );
}
