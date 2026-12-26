import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  FileJson,
  FolderTree,
  Hash,
  Link2,
  Search,
  ShieldCheck,
  Upload,
  Wand2,
} from 'lucide-react';
import { api } from '../services/api';
import type { EndpointSpec, SwaggerImportResponse } from '../types';
import { MethodBadge, ruleChips } from '../components/Badges';
import { JsonViewer, InlineError } from '../components/JsonViewer';
import { MockBanner, Spinner } from '../components/MockBanner';

export default function ApiExplorerPage() {
  const navigate = useNavigate();
  const [spec, setSpec] = useState<SwaggerImportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [collapsedTags, setCollapsedTags] = useState<Record<string, boolean>>({});
  const [importMode, setImportMode] = useState<'sample' | 'file' | 'url'>('sample');
  const [sourceUrl, setSourceUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const fetchEndpoints = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getEndpoints();
      const meta = await api.getSpecInfo();
      setSpec({
        spec_id: res.spec_id,
        name: meta?.name || 'Swagger V1',
        version: meta?.version || 'V1',
        endpoints_count: res.endpoints.length,
        endpoints: res.endpoints,
      });
      setSelectedId((prev) => prev || res.endpoints[0]?.endpoint_id || null);
    } catch (e: any) {
      setError(e?.message || 'Không tải được endpoint');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEndpoints();
  }, [fetchEndpoints]);

  const runImport = async (payload: { source_type: 'url' | 'file'; content: string; name?: string }) => {
    setImporting(true);
    setImportMsg(null);
    setError(null);
    try {
      const res = await api.importSwagger(payload);
      setSpec(res);
      setSelectedId(res.endpoints[0]?.endpoint_id || null);
      setImportMsg(`Đã import "${res.name}" — ${res.endpoints_count} endpoints, spec_id=${res.spec_id}`);
    } catch (e: any) {
      setError(e?.message || 'Import thất bại');
    } finally {
      setImporting(false);
    }
  };

  const onFile = async (file: File) => {
    const text = await file.text();
    await runImport({ source_type: 'file', content: text, name: file.name });
  };

  const filtered = useMemo(() => {
    if (!spec) return [];
    const q = search.trim().toLowerCase();
    if (!q) return spec.endpoints;
    return spec.endpoints.filter(
      (e) =>
        e.path.toLowerCase().includes(q) ||
        e.method.toLowerCase().includes(q) ||
        (e.summary || '').toLowerCase().includes(q) ||
        e.endpoint_id.toLowerCase().includes(q)
    );
  }, [spec, search]);

  const grouped = useMemo(() => {
    const map = new Map<string, EndpointSpec[]>();
    for (const ep of filtered) {
      const tag = ep.tags?.[0] || 'Default';
      if (!map.has(tag)) map.set(tag, []);
      map.get(tag)!.push(ep);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const selected = spec?.endpoints.find((e) => e.endpoint_id === selectedId) || null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-brand-600">Màn hình 1 · [Generate — Rule-based]</div>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink-900">API Explorer</h1>
          <p className="text-sm text-ink-500">Import Swagger V1, xem cây endpoints và schema rules (required, type, enum, min/max) kèm metadata Maintain.</p>
        </div>
        <button
          type="button"
          className="btn-primary"
          disabled={!spec || spec.endpoints.length === 0}
          onClick={() => navigate('/studio')}
        >
          <Wand2 size={16} /> Sang AI Test Case Studio
        </button>
      </div>

      <MockBanner
        onReset={() => {
          setSelectedId(null);
          fetchEndpoints();
        }}
      />

      <section className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-ink-200 bg-ink-50 p-0.5 text-xs font-semibold">
            {(
              [
                ['sample', 'Swagger V1 mẫu'],
                ['file', 'Upload file JSON/YAML'],
                ['url', 'Từ URL'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setImportMode(m)}
                className={`rounded-md px-3 py-1.5 transition ${importMode === m ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {importMode === 'sample' && (
            <button
              type="button"
              className="btn-primary"
              disabled={importing}
              onClick={() => runImport({ source_type: 'url', content: '', name: 'Shop API — Swagger V1' })}
            >
              {importing ? <Spinner label="Đang parse..." /> : <><FileJson size={15} /> Import Swagger V1 mẫu</>}
            </button>
          )}

          {importMode === 'file' && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".json,.yaml,.yml"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onFile(f);
                  e.target.value = '';
                }}
              />
              <button type="button" className="btn-primary" disabled={importing} onClick={() => fileRef.current?.click()}>
                {importing ? <Spinner label="Đang parse..." /> : <><Upload size={15} /> Chọn file Swagger</>}
              </button>
              <span className="text-xs text-ink-500">Hỗ trợ OpenAPI 3 JSON/YAML (mock: JSON được parse client-side).</span>
            </>
          )}

          {importMode === 'url' && (
            <div className="flex min-w-[280px] flex-1 items-center gap-2">
              <div className="relative flex-1">
                <Link2 size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                <input
                  className="input pl-8"
                  placeholder="https://petstore.swagger.io/v2/swagger.json"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn-primary"
                disabled={importing || !sourceUrl.trim()}
                onClick={() => runImport({ source_type: 'url', content: sourceUrl.trim() })}
              >
                {importing ? <Spinner label="Đang tải..." /> : <><Link2 size={15} /> Import từ URL</>}
              </button>
            </div>
          )}
        </div>
        {importMsg && <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{importMsg}</div>}
        <div className="mt-3">
          <InlineError message={error} />
        </div>
      </section>

      {loading && !spec ? (
        <div className="card flex items-center justify-center p-16">
          <Spinner label="Đang tải danh sách endpoints..." />
        </div>
      ) : !spec ? null : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
          <section className="card flex flex-col overflow-hidden">
            <div className="border-b border-ink-100 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink-800">
                  <FolderTree size={16} className="text-brand-600" /> Endpoints ({spec.endpoints.length})
                </div>
                <span className="rounded-md bg-ink-100 px-2 py-0.5 font-mono text-[11px] text-ink-600">{spec.version}</span>
              </div>
              <div className="relative mt-3">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
                <input className="input pl-8" placeholder="Tìm path, method, summary..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
            <div className="max-h-[640px] flex-1 overflow-auto p-2">
              {grouped.length === 0 && <div className="p-6 text-center text-sm text-ink-400">Không có endpoint khớp bộ lọc.</div>}
              {grouped.map(([tag, eps]) => {
                const collapsed = !!collapsedTags[tag];
                return (
                  <div key={tag} className="mb-1">
                    <button
                      type="button"
                      onClick={() => setCollapsedTags((p) => ({ ...p, [tag]: !p[tag] }))}
                      className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-bold uppercase tracking-wide text-ink-500 hover:bg-ink-50"
                    >
                      {collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                      {tag}
                      <span className="ml-auto rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600">{eps.length}</span>
                    </button>
                    {!collapsed &&
                      eps.map((ep) => {
                        const active = ep.endpoint_id === selectedId;
                        return (
                          <button
                            key={ep.endpoint_id}
                            type="button"
                            onClick={() => setSelectedId(ep.endpoint_id)}
                            className={`mb-0.5 flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                              active ? 'border-brand-300 bg-brand-50' : 'border-transparent hover:bg-ink-50'
                            }`}
                          >
                            <MethodBadge method={ep.method} />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-mono text-[12.5px] font-medium text-ink-900">{ep.path}</div>
                              <div className="truncate text-[11.5px] text-ink-500">{ep.summary}</div>
                            </div>
                            <span className="mt-0.5 shrink-0 rounded bg-ink-100 px-1.5 py-0.5 font-mono text-[10px] text-ink-500">{ep.endpoint_id}</span>
                          </button>
                        );
                      })}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="min-w-0 space-y-4">
            {!selected ? (
              <div className="card p-10 text-center text-sm text-ink-400">Chọn một endpoint ở cây bên trái để xem schema rules.</div>
            ) : (
              <>
                <div className="card p-5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <MethodBadge method={selected.method} />
                    <code className="break-all font-mono text-base font-semibold text-ink-900">{selected.path}</code>
                    {selected.tags?.map((t) => (
                      <span key={t} className="rounded-md bg-ink-100 px-2 py-0.5 text-[11px] font-semibold text-ink-600">
                        {t}
                      </span>
                    ))}
                  </div>
                  <p className="mt-2 text-sm text-ink-600">{selected.summary}</p>
                  <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <MetaTile icon={<Hash size={14} />} label="endpoint_id" value={selected.endpoint_id} />
                    <MetaTile icon={<ShieldCheck size={14} />} label="rule_hash" value={selected.rule_hash} />
                    <MetaTile
                      icon={<FolderTree size={14} />}
                      label="required_fields"
                      value={selected.required_fields.length ? selected.required_fields.join(', ') : '—'}
                    />
                  </div>
                </div>

                <div className="card overflow-hidden">
                  <div className="border-b border-ink-100 px-5 py-3">
                    <h3 className="text-sm font-semibold text-ink-800">Schema Rules phục vụ sinh Declarative Test Spec</h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-ink-50 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                        <tr>
                          <th className="px-5 py-2.5">field_path</th>
                          <th className="px-3 py-2.5">type / format</th>
                          <th className="px-3 py-2.5">Ràng buộc</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-ink-100">
                        {Object.entries(selected.rules).map(([fp, rule]) => (
                          <tr key={fp} className="align-top">
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-2">
                                <code className="font-mono text-[12.5px] font-medium text-ink-900">{fp}</code>
                                {rule.required && (
                                  <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose-600">required</span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              <span className="rounded bg-sky-50 px-2 py-0.5 font-mono text-[11.5px] text-sky-700">{rule.type || 'any'}</span>
                              {rule.format && <span className="ml-1.5 rounded bg-violet-50 px-2 py-0.5 font-mono text-[11.5px] text-violet-700">{rule.format}</span>}
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex flex-wrap gap-1.5">
                                {ruleChips(rule as Record<string, unknown>)
                                  .filter((c) => !['string', 'number', 'integer'].includes(c) || rule.format)
                                  .map((c) => (
                                    <span key={c} className="rounded-md border border-ink-200 bg-ink-50 px-2 py-0.5 font-mono text-[11px] text-ink-700">
                                      {c}
                                    </span>
                                  ))}
                                {rule.description && <span className="text-xs text-ink-500">{rule.description}</span>}
                              </div>
                            </td>
                          </tr>
                        ))}
                        {Object.keys(selected.rules).length === 0 && (
                          <tr>
                            <td colSpan={3} className="px-5 py-6 text-center text-sm text-ink-400">
                              Endpoint không có tham số / body schema.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {selected.params && selected.params.length > 0 && (
                  <div className="card overflow-hidden">
                    <div className="border-b border-ink-100 px-5 py-3 text-sm font-semibold text-ink-800">Parameters</div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-ink-50 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
                          <tr>
                            <th className="px-5 py-2.5">name</th>
                            <th className="px-3 py-2.5">in</th>
                            <th className="px-3 py-2.5">required</th>
                            <th className="px-3 py-2.5">schema</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-ink-100">
                          {selected.params.map((p) => (
                            <tr key={`${p.in}.${p.name}`}>
                              <td className="px-5 py-2.5 font-mono text-[12.5px] text-ink-900">{p.name}</td>
                              <td className="px-3 py-2.5 text-ink-600">{p.in}</td>
                              <td className="px-3 py-2.5">{p.required ? 'Yes' : 'No'}</td>
                              <td className="px-3 py-2.5 font-mono text-[11.5px] text-ink-600">{p.schema ? ruleChips(p.schema as Record<string, unknown>).join(' · ') : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="card overflow-hidden">
                  <div className="border-b border-ink-100 px-5 py-3 text-sm font-semibold text-ink-800">EndpointSpec (JSON đầy đủ)</div>
                  <div className="p-4">
                    <JsonViewer value={selected} maxHeight={340} />
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function MetaTile({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-500">
        {icon} {label}
      </div>
      <div className="mt-1 break-all font-mono text-[12px] text-ink-800">{value}</div>
    </div>
  );
}
