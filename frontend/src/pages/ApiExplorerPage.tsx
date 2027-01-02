import { useEffect, useMemo, useState } from "react";
import {
  BookOpenCheck,
  Bot,
  CheckCircle2,
  CheckSquare,
  FileCode2,
  FileText,
  Globe,
  Hash,
  Loader2,
  Search,
  Sparkles,
  Square,
  Upload,
  AlertTriangle,
  XCircle,
} from "lucide-react";
import { MethodBadge } from "../components/Badges";
import { api } from "../services/api";
import type {
  AiSkillInfo,
  EndpointSpec,
  SrsCoverageStatus,
  SrsMappingResponse,
  SwaggerSpecSummary,
} from "../types/contracts";

interface Props {
  specs: SwaggerSpecSummary[];
  activeSpecId: string | null;
  endpoints: EndpointSpec[];
  srsMapping: SrsMappingResponse | null;
  skills: AiSkillInfo[];
  importing: boolean;
  mappingSrs: boolean;
  generating: boolean;
  onSelectSpec: (specId: string) => void;
  onImportSwagger: (payload: {
    source_type: "url" | "file";
    name: string;
    content: string;
  }) => Promise<void>;
  onLoadSrsSample: () => Promise<{ srs_name: string; srs_content: string } | null>;
  onAnalyzeSrs: (payload: { srs_name: string; srs_content: string }) => Promise<void>;
  onGenerateTests: (
    endpointIds: string[],
    options?: {
      srs_content?: string;
      srs_name?: string;
      enforce_srs_coverage?: boolean;
    }
  ) => Promise<void>;
}

const DEFAULT_SWAGGER_URL = "https://minishop.ivshcm.com/openapi.json";

const SRS_STATUS_BADGE: Record<SrsCoverageStatus, { cls: string; label: string }> = {
  COVERED: {
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
    label: "COVERED",
  },
  PARTIAL: {
    cls: "bg-amber-50 text-amber-800 border-amber-200",
    label: "PARTIAL",
  },
  MISSING_IN_SWAGGER: {
    cls: "bg-rose-50 text-rose-700 border-rose-200",
    label: "MISSING IN SWAGGER",
  },
};

export function ApiExplorerPage({
  specs,
  activeSpecId,
  endpoints,
  srsMapping,
  skills,
  importing,
  mappingSrs,
  generating,
  onSelectSpec,
  onImportSwagger,
  onLoadSrsSample,
  onAnalyzeSrs,
  onGenerateTests,
}: Props) {
  const [sourceType, setSourceType] = useState<"url" | "file">("url");
  const [specName, setSpecName] = useState("Mini Shop API Lab V1");
  const [urlInput, setUrlInput] = useState(DEFAULT_SWAGGER_URL);
  const [fileContent, setFileContent] = useState("");
  const [search, setSearch] = useState("");
  const [methodFilter, setMethodFilter] = useState<string>("ALL");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const [srsName, setSrsName] = useState("MiniShop API Lab — SRS v1.0");
  const [srsContent, setSrsContent] = useState("");
  const [srsFilter, setSrsFilter] = useState<string>("ALL");
  const [enforceSrs, setEnforceSrs] = useState<boolean>(true);
  const [parsingSrsFile, setParsingSrsFile] = useState<boolean>(false);
  const [srsFileError, setSrsFileError] = useState<string | null>(null);

  useEffect(() => {
    if (srsMapping) {
      setSrsName(srsMapping.srs_name || "SRS v1.0");
      setSrsContent(srsMapping.srs_content || "");
    }
  }, [srsMapping]);

  const filteredEndpoints = useMemo(() => {
    return endpoints.filter((ep) => {
      const matchMethod = methodFilter === "ALL" || ep.method === methodFilter;
      const q = search.trim().toLowerCase();
      const matchSearch =
        !q ||
        ep.path.toLowerCase().includes(q) ||
        ep.summary.toLowerCase().includes(q) ||
        ep.method.toLowerCase().includes(q);
      return matchMethod && matchSearch;
    });
  }, [endpoints, methodFilter, search]);

  const focusedEndpoint = useMemo(() => {
    if (focusedId) {
      const match = endpoints.find((e) => e.endpoint_id === focusedId);
      if (match) return match;
    }
    return filteredEndpoints[0] || null;
  }, [endpoints, filteredEndpoints, focusedId]);

  const filteredSrsItems = useMemo(() => {
    if (!srsMapping) return [];
    if (srsFilter === "ALL") return srsMapping.items;
    return srsMapping.items.filter((i) => i.coverage_status === srsFilter);
  }, [srsMapping, srsFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === filteredEndpoints.length && filteredEndpoints.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredEndpoints.map((e) => e.endpoint_id)));
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSpecName(file.name.replace(/\.(json|ya?ml)$/i, ""));
    const reader = new FileReader();
    reader.onload = () => {
      setFileContent(String(reader.result || ""));
    };
    reader.readAsText(file);
  };

  const handleSrsFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSrsFileError(null);
    const cleanName = file.name.replace(/\.(docx|md|txt)$/i, "");
    setSrsName(cleanName);

    if (file.name.toLowerCase().endsWith(".docx")) {
      setParsingSrsFile(true);
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const dataUrl = String(reader.result || "");
          const base64 = dataUrl.includes(",") ? dataUrl.split(",", 2)[1] : dataUrl;
          const parsed = await api.parseSrsFile({
            filename: file.name,
            content_base64: base64,
          });
          setSrsName(parsed.srs_name || cleanName);
          setSrsContent(parsed.srs_content);
        } catch (err: any) {
          setSrsFileError(err?.message || "Không đọc được file .docx");
        } finally {
          setParsingSrsFile(false);
        }
      };
      reader.onerror = () => {
        setSrsFileError("Lỗi đọc file từ máy tính.");
        setParsingSrsFile(false);
      };
      reader.readAsDataURL(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setSrsContent(String(reader.result || ""));
    };
    reader.readAsText(file);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = sourceType === "url" ? urlInput.trim() : fileContent.trim();
    if (!content) return;
    await onImportSwagger({
      source_type: sourceType,
      name: specName.trim() || "Swagger V1",
      content,
    });
    setSelectedIds(new Set());
  };

  const handleSrsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srsContent.trim() || !activeSpecId) return;
    await onAnalyzeSrs({
      srs_name: srsName.trim() || "SRS v1.0",
      srs_content: srsContent.trim(),
    });
  };

  const handleLoadSample = async () => {
    const sample = await onLoadSrsSample();
    if (sample) {
      setSrsName(sample.srs_name);
      setSrsContent(sample.srs_content);
    }
  };

  const handleGenerate = async () => {
    const ids =
      selectedIds.size > 0
        ? Array.from(selectedIds)
        : filteredEndpoints.map((e) => e.endpoint_id);
    if (ids.length === 0) return;
    await onGenerateTests(ids, {
      srs_content: srsContent.trim() || undefined,
      srs_name: srsName.trim() || "SRS v1.0",
      enforce_srs_coverage: enforceSrs,
    });
  };

  const handleGenerateCoverAllSrs = async () => {
    const allIds = endpoints.map((e) => e.endpoint_id);
    if (allIds.length === 0 || !srsContent.trim()) return;
    await onGenerateTests(allIds, {
      srs_content: srsContent.trim(),
      srs_name: srsName.trim() || "SRS v1.0",
      enforce_srs_coverage: true,
    });
  };

  const cleanFieldRules = (rules: Record<string, any>) =>
    Object.fromEntries(Object.entries(rules || {}).filter(([k]) => !k.startsWith("_")));

  return (
    <div className="space-y-5">
      {/* Active AI Role Skills Strip */}
      {skills.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-4 py-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-800">
            <Bot className="h-3.5 w-3.5" /> AI Role Skills (SKILL.md):
          </span>
          {skills.map((sk) => (
            <span
              key={sk.name}
              title={`${sk.description} (${sk.file})`}
              className="rounded-md border border-indigo-200 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-indigo-700"
            >
              {sk.role}
            </span>
          ))}
        </div>
      )}

      {/* Import Swagger Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              1. Import Swagger / OpenAPI (Output của Developer)
            </h2>
            <p className="text-xs text-slate-500">
              Hỗ trợ OpenAPI 3.0 & 3.1.0 (tự động giải mã $ref, trích xuất rules và tính SHA-256 rule_hash)
            </p>
          </div>
          {specs.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Spec đã lưu:</span>
              <select
                value={activeSpecId || ""}
                onChange={(e) => {
                  setSelectedIds(new Set());
                  setFocusedId(null);
                  onSelectSpec(e.target.value);
                }}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                {specs.map((s) => (
                  <option key={s.spec_id} value={s.spec_id}>
                    {s.name} ({s.version})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <form onSubmit={handleImportSubmit} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSourceType("url")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                sourceType === "url"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              <Globe className="h-3.5 w-3.5" /> Từ URL
            </button>
            <button
              type="button"
              onClick={() => setSourceType("file")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                sourceType === "file"
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              <Upload className="h-3.5 w-3.5" /> Upload / Dán JSON-YAML
            </button>
            <input
              type="text"
              value={specName}
              onChange={(e) => setSpecName(e.target.value)}
              placeholder="Tên bản Swagger (vd: Mini Shop V1)"
              className="ml-auto w-60 rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {sourceType === "url" ? (
            <div className="flex gap-2">
              <input
                type="url"
                required
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://minishop.ivshcm.com/openapi.json"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={importing}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
              >
                {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCode2 className="h-4 w-4" />}
                {importing ? "Đang parse..." : "Import & Parse"}
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <input
                type="file"
                accept=".json,.yaml,.yml"
                onChange={handleFileUpload}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
              />
              <textarea
                rows={4}
                value={fileContent}
                onChange={(e) => setFileContent(e.target.value)}
                placeholder="Hoặc dán trực tiếp nội dung OpenAPI JSON / YAML vào đây..."
                className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={importing || !fileContent.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileCode2 className="h-4 w-4" />}
                {importing ? "Đang parse..." : "Import & Parse"}
              </button>
            </div>
          )}
        </form>
      </div>

      {/* SRS / Requirements & Swagger Mapping Card (SDLC) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                2. Đầu vào SRS / Requirements & So sánh độ phủ Swagger (SDLC)
              </h2>
              <span className="rounded border border-violet-200 bg-violet-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-700">
                SKILL: qa-srs-mapper
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Đối chiếu đặc tả nghiệp vụ SRS với các API trong Swagger để kiểm tra API đã cover đủ business hay còn thiếu/lệch trước khi sinh test.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <FileText className="h-3.5 w-3.5" /> Nạp SRS MiniShop v1.0 mẫu
            </button>
          </div>
        </div>

        <form onSubmit={handleSrsSubmit} className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={srsName}
              onChange={(e) => setSrsName(e.target.value)}
              placeholder="Tên tài liệu SRS (vd: MiniShop SRS v1.0)"
              className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
            />
            <input
              type="file"
              accept=".docx,.md,.txt"
              onChange={handleSrsFileUpload}
              className="text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-violet-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-violet-700 hover:file:bg-violet-100"
            />
            {parsingSrsFile && (
              <span className="inline-flex items-center gap-1 text-xs text-violet-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang trích xuất .docx...
              </span>
            )}
            <button
              type="submit"
              disabled={mappingSrs || !activeSpecId || !srsContent.trim()}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-violet-700 disabled:opacity-50"
            >
              {mappingSrs ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <BookOpenCheck className="h-3.5 w-3.5" />
              )}
              {mappingSrs ? "Đang đối chiếu..." : "Compare & Map SRS ↔ Swagger"}
            </button>
            <button
              type="button"
              onClick={handleGenerateCoverAllSrs}
              disabled={generating || mappingSrs || !activeSpecId || endpoints.length === 0 || !srsContent.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
              title="Tự động đối chiếu SRS ↔ Swagger và ép AI sinh đủ test case cover 100% các yêu cầu SRS khả thi"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {generating ? "Đang ép AI cover 100% SRS..." : "Sinh Test Cover 100% SRS"}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-emerald-800">
              <input
                type="checkbox"
                checked={enforceSrs}
                onChange={(e) => setEnforceSrs(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
              />
              Ép AI sinh đủ test case cover 100% yêu cầu SRS (Strict SRS Enforcement + Audit & bù gap)
            </label>
          </div>

          {srsFileError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {srsFileError}
            </div>
          )}

          <textarea
            rows={4}
            value={srsContent}
            onChange={(e) => setSrsContent(e.target.value)}
            placeholder="Upload file SRS (.docx, .md, .txt) hoặc dán trực tiếp nội dung yêu cầu nghiệp vụ vào đây..."
            className="w-full rounded-lg border border-slate-300 p-2.5 font-mono text-xs focus:border-violet-500 focus:outline-none"
          />
        </form>

        {/* SRS Traceability Matrix */}
        {srsMapping && (
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-lg border border-violet-200 bg-violet-50/50 p-3">
                <div className="text-[11px] font-medium text-violet-700">SRS Coverage</div>
                <div className="mt-0.5 text-xl font-bold text-violet-900">
                  {srsMapping.summary.srs_coverage_pct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] font-medium text-slate-600">Tổng Yêu Cầu</div>
                <div className="mt-0.5 text-xl font-bold text-slate-900">
                  {srsMapping.summary.total_requirements}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                <div className="flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                  <CheckCircle2 className="h-3 w-3" /> Covered
                </div>
                <div className="mt-0.5 text-xl font-bold text-emerald-800">
                  {srsMapping.summary.covered}
                </div>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <div className="flex items-center gap-1 text-[11px] font-medium text-amber-700">
                  <AlertTriangle className="h-3 w-3" /> Partial
                </div>
                <div className="mt-0.5 text-xl font-bold text-amber-800">
                  {srsMapping.summary.partial}
                </div>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3">
                <div className="flex items-center gap-1 text-[11px] font-medium text-rose-700">
                  <XCircle className="h-3 w-3" /> Missing
                </div>
                <div className="mt-0.5 text-xl font-bold text-rose-800">
                  {srsMapping.summary.missing_in_swagger}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700">
                Bảng ánh xạ SRS ↔ Swagger ({filteredSrsItems.length}/{srsMapping.items.length})
              </div>
              <div className="flex gap-1.5">
                {(["ALL", "COVERED", "PARTIAL", "MISSING_IN_SWAGGER"] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setSrsFilter(st)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                      srsFilter === st
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {st === "ALL" ? "Tất cả" : st.replace(/_/g, " ")}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-80 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Req ID</th>
                    <th className="px-3 py-2">Yêu cầu SRS</th>
                    <th className="px-3 py-2">Trạng thái</th>
                    <th className="px-3 py-2">Swagger APIs</th>
                    <th className="px-3 py-2">Gap / Đề xuất</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSrsItems.map((item) => {
                    const badge = SRS_STATUS_BADGE[item.coverage_status] || SRS_STATUS_BADGE.PARTIAL;
                    return (
                      <tr key={item.req_id} className="align-top hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-mono font-bold text-indigo-700 whitespace-nowrap">
                          {item.req_id}
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-800">{item.title}</div>
                          <div className="text-[10px] uppercase text-slate-400">{item.category}</div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          {item.mapped_endpoints.length === 0 ? (
                            <span className="italic text-rose-500">Chưa có trong Swagger</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {item.mapped_endpoints.slice(0, 3).map((ep) => (
                                <code key={ep} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700">
                                  {ep}
                                </code>
                              ))}
                              {item.mapped_endpoints.length > 3 && (
                                <span className="text-[10px] text-slate-400">
                                  +{item.mapped_endpoints.length - 3} API
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          <div>{item.gap_detail}</div>
                          {item.recommended_tests.length > 0 && (
                            <div className="mt-1 text-[11px] text-indigo-700">
                              → {item.recommended_tests[0]}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Main Split View: Endpoints List & Inspector */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Endpoint List */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-5">
          <div className="border-b border-slate-200 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Endpoints ({filteredEndpoints.length}/{endpoints.length})
              </h3>
              <button
                type="button"
                onClick={handleGenerate}
                disabled={generating || filteredEndpoints.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50"
                title="Dùng SKILL: qa-test-case-generator (kết hợp Swagger + SRS)"
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {generating
                  ? "AI đang sinh test..."
                  : selectedIds.size > 0
                  ? `Sinh AI Test (${selectedIds.size})`
                  : `Sinh AI Test (${filteredEndpoints.length})`}
              </button>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {setSelectedIds(new Set()); setFocusedId(null); setSearch(e.target.value);}}
                  placeholder="Tìm path hoặc mô tả..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pr-2 pl-8 text-xs focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <select
                value={methodFilter}
                onChange={(e) => {setSelectedIds(new Set()); setFocusedId(null); setMethodFilter(e.target.value);}}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700"
              >
                <option value="ALL">ALL</option>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
                <option value="PUT">PUT</option>
                <option value="PATCH">PATCH</option>
                <option value="DELETE">DELETE</option>
              </select>
            </div>

            {filteredEndpoints.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAll}
                className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-800"
              >
                {selectedIds.size === filteredEndpoints.length ? (
                  <CheckSquare className="h-3.5 w-3.5" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                {selectedIds.size === filteredEndpoints.length
                  ? "Bỏ chọn tất cả"
                  : "Chọn tất cả endpoints đang hiển thị"}
              </button>
            )}
          </div>

          <div className="max-h-[540px] divide-y divide-slate-100 overflow-y-auto">
            {filteredEndpoints.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                Chưa có endpoint nào. Hãy bấm <strong>Import & Parse</strong> ở trên để nạp Swagger V1.
              </div>
            ) : (
              filteredEndpoints.map((ep) => {
                const isFocused = focusedEndpoint?.endpoint_id === ep.endpoint_id;
                const isSelected = selectedIds.has(ep.endpoint_id);
                return (
                  <div
                    key={ep.endpoint_id}
                    onClick={() => setFocusedId(ep.endpoint_id)}
                    className={`flex cursor-pointer items-start gap-2.5 px-4 py-3 transition ${
                      isFocused ? "bg-indigo-50/70" : "hover:bg-slate-50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(ep.endpoint_id);
                      }}
                      className="mt-0.5 text-slate-400 hover:text-indigo-600"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4 w-4 text-indigo-600" />
                      ) : (
                        <Square className="h-4 w-4" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <MethodBadge method={ep.method} />
                        <span className="truncate font-mono text-xs font-semibold text-slate-800">
                          {ep.path}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500">{ep.summary}</p>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Endpoint Inspector */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
          {!focusedEndpoint ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-400">
              Chọn một endpoint bên trái để xem chi tiết schema & rules.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <MethodBadge method={focusedEndpoint.method} />
                  <h3 className="font-mono text-sm font-bold text-slate-900">
                    {focusedEndpoint.path}
                  </h3>
                </div>
                <span
                  title={focusedEndpoint.rule_hash}
                  className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-600"
                >
                  <Hash className="h-3 w-3 text-slate-400" />
                  {focusedEndpoint.rule_hash.slice(0, 12)}
                </span>
              </div>

              <div>
                <p className="text-sm font-semibold text-slate-800">{focusedEndpoint.summary}</p>
                {focusedEndpoint.rules?._description && (
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    {focusedEndpoint.rules._description}
                  </p>
                )}
              </div>

              {focusedEndpoint.required_fields.length > 0 && (
                <div>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Required Fields
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {focusedEndpoint.required_fields.map((f) => (
                      <span
                        key={f}
                        className="rounded bg-rose-50 px-2 py-0.5 font-mono text-xs font-medium text-rose-700"
                      >
                        {f}*
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Parameters Schema
                  </h4>
                  <pre className="max-h-48 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-100">
                    {JSON.stringify(focusedEndpoint.params_schema, null, 2)}
                  </pre>
                </div>
                <div>
                  <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Request Body Schema
                  </h4>
                  <pre className="max-h-48 overflow-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-100">
                    {JSON.stringify(focusedEndpoint.body_schema, null, 2)}
                  </pre>
                </div>
              </div>

              <div>
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Extracted Validation Rules
                </h4>
                <pre className="max-h-52 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-800">
                  {JSON.stringify(cleanFieldRules(focusedEndpoint.rules), null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
