import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  Compass,
  FlaskConical,
  RefreshCw,
  Layers,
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
  const [activeTab, setActiveTab] = useState<TabKey>("dashboard");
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
    if (location.protocol !== "file:") bootstrap();
    else setBackendOnline(false);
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
    if (tests.some(t => endpointIds.includes(t.endpoint_id)) &&
        !window.confirm("Sinh lại test có thể thay thế test cũ của các API đã chọn. Tiếp tục?")) return;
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
    if (!testIds.length || running) return;
    if (!window.confirm(`Gửi ${testIds.length} test đến ${targetBaseUrl || "backend mặc định"}? Các bước có thể tạo hoặc thay đổi dữ liệu.`)) return;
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

  const offline = location.protocol === "file:";
  const tabs = [
    {id:"explorer", name:"API Explorer", icon:Compass},
    {id:"studio", name:"AI Test Case Studio", icon:FlaskConical},
    {id:"dashboard", name:"Execution Dashboard", icon:Activity}
  ] as const;
  return (
    <div className="lab">
      <header className="mast">
        <div className="frame mast-in">
          <div className="brand"><span><Layers size={23}/></span>API<span className="accent">Lab</span></div>
          <nav>{tabs.filter(t=>!offline||t.id==="dashboard").map(({id,name,icon:Icon}) =>
            <button key={id} aria-current={activeTab===id?"page":undefined} onClick={()=>setActiveTab(id)}>
              <Icon size={17}/>{name}
            </button>
          )}</nav>
          <button className="connection" disabled={offline} title={offline?"Bản xem thử ngoại tuyến":"Làm mới kết nối"} onClick={bootstrap}>
            <i className={backendOnline?"online":""}/>{backendOnline===null?"Đang kết nối":backendOnline?"FastAPI online":"Offline"}{!offline&&<RefreshCw size={14}/>}
          </button>
        </div>
      </header>
      <main className="frame content">
        <div className="space-y-5">
          {activeTab!=="dashboard" && <div className="heading">
            <div><h1>{activeTab==="explorer"?"API Explorer":"AI Test Case Studio"}</h1>
            <p>{activeTab==="explorer"?"Nạp đặc tả OpenAPI và chọn các API cần kiểm thử.":"Kiểm tra dữ liệu và chọn test để chạy trên Backend V1."}</p></div>
            {activeTab==="studio" && <button className="primary" onClick={()=>setActiveTab("explorer")}>Chọn API để sinh test</button>}
          </div>}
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
              onPrepare={()=>setActiveTab(tests.length?"studio":"explorer")}
              onReview={()=>setActiveTab("studio")}
              specName={specs.find(s=>s.spec_id===runBatches.find(b=>b.run_batch_id===activeRun?.run_batch_id)?.spec_id)?.name || "Báo cáo kiểm thử"}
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
