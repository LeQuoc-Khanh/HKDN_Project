import { useMemo, useState } from "react";
import {
  CheckSquare,
  FileCode2,
  Globe,
  Hash,
  Loader2,
  Search,
  Sparkles,
  Square,
  Upload,
} from "lucide-react";
import { MethodBadge } from "../components/Badges";
import type { EndpointSpec, SwaggerSpecSummary } from "../types/contracts";

interface Props {
  specs: SwaggerSpecSummary[];
  activeSpecId: string | null;
  endpoints: EndpointSpec[];
  importing: boolean;
  generating: boolean;
  onSelectSpec: (specId: string) => void;
  onImportSwagger: (payload: {
    source_type: "url" | "file";
    name: string;
    content: string;
  }) => Promise<void>;
  onGenerateTests: (endpointIds: string[]) => Promise<void>;
}

const DEFAULT_SWAGGER_URL = "https://minishop.ivshcm.com/openapi.json";

export function ApiExplorerPage({
  specs,
  activeSpecId,
  endpoints,
  importing,
  generating,
  onSelectSpec,
  onImportSwagger,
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

  const handleGenerate = async () => {
    const ids =
      selectedIds.size > 0
        ? Array.from(selectedIds)
        : filteredEndpoints.map((e) => e.endpoint_id);
    if (ids.length === 0) return;
    await onGenerateTests(ids);
  };

  const cleanFieldRules = (rules: Record<string, any>) =>
    Object.fromEntries(Object.entries(rules || {}).filter(([k]) => !k.startsWith("_")));

  return (
    <div className="space-y-5">
      {/* Import Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Import Swagger / OpenAPI Specification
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
                <pre className="max-h-52 overflow-auto rounded-lg bg-slate-50 border border-slate-200 p-3 text-[11px] text-slate-800">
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
