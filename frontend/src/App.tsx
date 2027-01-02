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
  AiSkillInfo,
  DeclarativeTestSpec,
  EndpointSpec,
  RunBatchSummary,
  RunExecuteResponse,
  SrsMappingResponse,
  SrsTestCoverageResponse,
  SwaggerSpecSummary,
  TestReviewResponse,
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
  const [srsMapping, setSrsMapping] = useState<SrsMappingResponse | null>(null);
  const [srsCoverage, setSrsCoverage] = useState<SrsTestCoverageResponse | null>(null);
  const [reviewResult, setReviewResult] = useState<TestReviewResponse | null>(null);
  const [skills, setSkills] = useState<AiSkillInfo[]>([]);
  const [runBatches, setRunBatches] = useState<RunBatchSummary[]>([]);
  const [activeRun, setActiveRun] = useState<RunExecuteResponse | null>(null);
  const [targetBaseUrl, setTargetBaseUrl] = useState("https://minishop.ivshcm.com");

  const [importing, setImporting] = useState(false);
  const [mappingSrs, setMappingSrs] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [validating, setValidating] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [running, setRunning] = useState(false);

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 4500);
  };

  const loadSpecData = useCallback(async (specId: string) => {
    const [eps, tcs, mapping, cov] = await Promise.all([
      api.getSpecEndpoints(specId),
      api.listTests({ spec_id: specId }),
      api.getSrsMapping(specId).catch(() => null),
      api.getSrsCoverage(specId).catch(() => null),
    ]);
    setEndpoints(eps);
    setTests(tcs);
    setSrsMapping(mapping);
    setSrsCoverage(cov);
    setReviewResult(null);
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      await api.checkHealth();
      setBackendOnline(true);
      setErrorMsg(null);
      const [specList, batches, skillRes] = await Promise.all([
        api.listSpecs(),
        api.listRuns(),
        api.listSkills().catch(() => ({ skills: [] })),
      ]);
      setSpecs(specList);
      setRunBatches(batches);
      setSkills(skillRes.skills || []);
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
      setSrsMapping(null);
      setSrsCoverage(null);
      setReviewResult(null);
      notify(`Đã import & parse thành công ${res.endpoints_count} endpoints!`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Import Swagger thất bại");
    } finally {
      setImporting(false);
    }
  };

  const handleLoadSrsSample = async () => {
    try {
      const sample = await api.getSrsSample();
      notify("Đã nạp sẵn SRS MiniShop v1.0 mẫu — bấm 'Compare & Map SRS ↔ Swagger' để phân tích.");
      return sample;
    } catch (err: any) {
      setErrorMsg(err?.message || "Không tải được SRS mẫu");
      return null;
    }
  };

  const handleAnalyzeSrs = async (payload: { srs_name: string; srs_content: string }) => {
    if (!activeSpecId) return;
    setMappingSrs(true);
    setErrorMsg(null);
    try {
      const res = await api.analyzeSrsMapping(activeSpecId, payload);
      setSrsMapping(res);
      const cov = await api.getSrsCoverage(activeSpecId).catch(() => null);
      setSrsCoverage(cov);
      notify(
        `Đã đối chiếu SRS ↔ Swagger (${res.summary.total_requirements} yêu cầu, độ phủ Swagger ${res.summary.srs_coverage_pct}%).`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Phân tích SRS ↔ Swagger thất bại");
    } finally {
      setMappingSrs(false);
    }
  };

  const handleReviewTests = async (ids: string[]) => {
    if (!activeSpecId) return;
    setReviewing(true);
    setErrorMsg(null);
    try {
      const res = await api.reviewTests(activeSpecId, ids);
      setReviewResult(res);
      notify(
        `QA Senior (${res.skill_used}) đã review ${res.items.length} tests — Điểm TB: ${res.average_score}/100 (${res.approved} Approved).`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "QA Senior Review thất bại");
    } finally {
      setReviewing(false);
    }
  };

  const handleExportPlaywright = async (ids: string[]) => {
    if (!activeSpecId) return;
    setExporting(true);
    setErrorMsg(null);
    try {
      const { filename } = await api.exportPlaywright({
        spec_id: activeSpecId,
        test_case_ids: ids,
        target_base_url: targetBaseUrl,
      });
      notify(`Đã tải Playwright script: ${filename}`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Xuất Playwright script thất bại");
    } finally {
      setExporting(false);
    }
  };

  const handleGenerateTests = async (
    endpointIds: string[],
    options?: {
      srs_content?: string;
      srs_name?: string;
      enforce_srs_coverage?: boolean;
    }
  ) => {
    if (!activeSpecId) return;
    if (
      tests.some((t) => endpointIds.includes(t.endpoint_id)) &&
      !window.confirm(
        "Sinh lại test có thể thay thế test cũ của các API đã chọn. Tiếp tục?"
      )
    )
      return;
    setGenerating(true);
    setErrorMsg(null);
    try {
      const created = await api.generateTests(activeSpecId, endpointIds, {
        srs_content: options?.srs_content,
        srs_name: options?.srs_name,
        enforce_srs_coverage: options?.enforce_srs_coverage ?? true,
      });
      const [allTests, mapping, cov] = await Promise.all([
        api.listTests({ spec_id: activeSpecId }),
        api.getSrsMapping(activeSpecId).catch(() => null),
        api.getSrsCoverage(activeSpecId).catch(() => null),
      ]);
      setTests(allTests);
      if (mapping) setSrsMapping(mapping);
      setSrsCoverage(cov);
      setActiveTab("studio");
      const covText = cov
        ? ` · Độ phủ SRS: ${cov.covered_requirements}/${cov.applicable_requirements} (${cov.srs_test_coverage_pct}%)`
        : "";
      notify(
        `AI đã sinh ${created.length} test cases và kiểm duyệt qua Validation Gate${covText}!`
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
      const [allTests, cov] = await Promise.all([
        api.listTests({ spec_id: activeSpecId }),
        api.getSrsCoverage(activeSpecId).catch(() => null),
      ]);
      setTests(allTests);
      setSrsCoverage(cov);
    }
    notify("Đã lưu và kiểm duyệt lại test case.");
  };

  const handleDeleteTest = async (testId: string) => {
    try {
      await api.deleteTest(testId);
      setTests((prev) => prev.filter((t) => t.test_id !== testId));
      if (activeSpecId) {
        api.getSrsCoverage(activeSpecId).then(setSrsCoverage).catch(() => {});
      }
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
      if (activeSpecId) {
        api.getSrsCoverage(activeSpecId).then(setSrsCoverage).catch(() => {});
      }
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
              srsMapping={srsMapping}
              skills={skills}
              importing={importing}
              mappingSrs={mappingSrs}
              generating={generating}
              onSelectSpec={handleSelectSpec}
              onImportSwagger={handleImportSwagger}
              onLoadSrsSample={handleLoadSrsSample}
              onAnalyzeSrs={handleAnalyzeSrs}
              onGenerateTests={handleGenerateTests}
            />
          )}

          {activeTab === "studio" && (
            <TestCaseStudioPage
              endpoints={endpoints}
              tests={tests}
              srsCoverage={srsCoverage}
              reviewResult={reviewResult}
              generating={generating}
              validating={validating}
              reviewing={reviewing}
              exporting={exporting}
              running={running}
              onRegenerateFullSrs={() =>
                handleGenerateTests(
                  endpoints.map((e) => e.endpoint_id),
                  { enforce_srs_coverage: true }
                )
              }
              onValidateTests={handleValidateTests}
              onReviewTests={handleReviewTests}
              onExportPlaywright={handleExportPlaywright}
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
