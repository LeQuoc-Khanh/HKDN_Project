import mockSwagger from '../mock/swagger_v1.json';
import mockTestCases from '../mock/test_cases.json';
import mockRunResults from '../mock/run_results.json';
import mockCoverage from '../mock/coverage.json';
import type {
  CoverageReport,
  DeclarativeTestSpec,
  EndpointSpec,
  ExecuteRunRequest,
  ExecuteRunResponse,
  FieldRule,
  GenerateTestsRequest,
  GenerateTestsResponse,
  HttpMethod,
  SwaggerImportRequest,
  SwaggerImportResponse,
  TestCase,
  TestType,
  ValidateTestsRequest,
  ValidateTestsResponse,
  ValidationError,
  ValidationResultItem,
  ValidationStatus,
} from '../types';

export const USE_MOCK: boolean = (import.meta.env.VITE_USE_MOCK ?? 'true') !== 'false';
const API_BASE: string = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  if (!res.ok) {
    let detail = '';
    try {
      const body = await res.json();
      detail = typeof body?.detail === 'string' ? body.detail : JSON.stringify(body);
    } catch {
      detail = await res.text().catch(() => '');
    }
    throw new Error(`[${res.status}] ${detail || res.statusText}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const LS_KEYS = {
  testCases: 'ai_api_testing.mock.test_cases',
  swagger: 'ai_api_testing.mock.swagger',
  lastRun: 'ai_api_testing.mock.last_run',
};

function lsRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function lsWrite(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
  }
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface MockState {
  spec: SwaggerImportResponse;
  testCases: TestCase[];
  lastRun?: ExecuteRunResponse;
  lastRunRequest?: ExecuteRunRequest;
}

function initialTestCases(): TestCase[] {
  const stored = lsRead<TestCase[] | null>(LS_KEYS.testCases, null);
  if (stored && Array.isArray(stored) && stored.length) return stored;
  return JSON.parse(JSON.stringify(mockTestCases.test_cases)) as TestCase[];
}

function initialSpec(): SwaggerImportResponse {
  const stored = lsRead<SwaggerImportResponse | null>(LS_KEYS.swagger, null);
  if (stored && stored.spec_id && Array.isArray(stored.endpoints)) return stored;
  return JSON.parse(JSON.stringify(mockSwagger)) as SwaggerImportResponse;
}

const mockState: MockState = {
  spec: initialSpec(),
  testCases: initialTestCases(),
};

export function resetMockStore() {
  mockState.spec = JSON.parse(JSON.stringify(mockSwagger)) as SwaggerImportResponse;
  mockState.testCases = JSON.parse(JSON.stringify(mockTestCases.test_cases)) as TestCase[];
  try {
    localStorage.removeItem(LS_KEYS.testCases);
    localStorage.removeItem(LS_KEYS.swagger);
    localStorage.removeItem(LS_KEYS.lastRun);
  } catch {
  }
}

function pseudoHash(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) h = ((h << 5) + h + input.charCodeAt(i)) >>> 0;
  return 'sha256_' + h.toString(16).padStart(8, '0') + (input.length % 97).toString(16).padStart(2, '0');
}

function resolveRef(doc: any, node: any, depth = 0): any {
  if (!node || typeof node !== 'object' || depth > 8) return node;
  if (typeof node.$ref === 'string' && node.$ref.startsWith('#/')) {
    const parts = node.$ref.slice(2).split('/');
    let cur: any = doc;
    for (const p of parts) cur = cur?.[p];
    return resolveRef(doc, cur, depth + 1);
  }
  return node;
}

function flattenSchema(doc: any, schema: any, prefix: string, out: Record<string, FieldRule>, required: string[] = []) {
  const s = resolveRef(doc, schema);
  if (!s || typeof s !== 'object') return;
  const requiredSet = new Set<string>(Array.isArray(s.required) ? s.required : []);
  const props = s.properties || {};
  const keys = Object.keys(props);
  if (!keys.length) {
    if (prefix) {
      out[prefix] = {
        type: s.type,
        format: s.format,
        min: s.minimum,
        max: s.maximum,
        minLength: s.minLength,
        maxLength: s.maxLength,
        pattern: s.pattern,
        enum: s.enum,
        required: required.includes(prefix.split('.').pop() || ''),
        description: s.description,
        default: s.default,
      };
    }
    return;
  }
  for (const k of keys) {
    const child = resolveRef(doc, props[k]);
    const path = `${prefix}.${k}`;
    if (requiredSet.has(k)) required.push(k);
    const rule: FieldRule = {
      type: child?.type,
      format: child?.format,
      min: child?.minimum,
      max: child?.maximum,
      minLength: child?.minLength,
      maxLength: child?.maxLength,
      pattern: child?.pattern,
      enum: child?.enum,
      required: requiredSet.has(k),
      description: child?.description,
      default: child?.default,
    };
    if (child?.type === 'object' && child.properties) {
      rule.properties = {};
      const sub: Record<string, FieldRule> = {};
      flattenSchema(doc, child, path, sub);
      Object.assign(out, sub);
      rule.properties = sub;
    } else if (child?.type === 'array' && child.items) {
      rule.items = {
        type: child.items.type,
        format: child.items.format,
        enum: child.items.enum,
        description: child.items.description,
      };
    }
    out[path] = rule;
  }
}

export function parseSwaggerText(content: string): { name: string; version: string; endpoints: EndpointSpec[] } | null {
  let doc: any;
  try {
    doc = JSON.parse(content);
  } catch {
    return null;
  }
  if (!doc || !doc.paths || typeof doc.paths !== 'object') return null;
  const endpoints: EndpointSpec[] = [];
  let idx = 0;
  const methods: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
  for (const [path, pathItemRaw] of Object.entries<any>(doc.paths)) {
    for (const method of methods) {
      const opRaw = pathItemRaw?.[method.toLowerCase()];
      if (!opRaw) continue;
      const op = resolveRef(doc, opRaw);
      idx += 1;
      const rules: Record<string, FieldRule> = {};
      const required_fields: string[] = [];
      const params: EndpointSpec['params'] = [];

      for (const pRaw of [...(pathItemRaw.parameters || []), ...(op.parameters || [])]) {
        const p = resolveRef(doc, pRaw);
        const loc = p.in === 'path' ? 'params' : p.in === 'header' ? 'headers' : 'query';
        const schema = resolveRef(doc, p.schema) || {};
        const fp = `${loc}.${p.name}`;
        rules[fp] = {
          type: schema.type,
          format: schema.format,
          min: schema.minimum,
          max: schema.maximum,
          minLength: schema.minLength,
          maxLength: schema.maxLength,
          enum: schema.enum,
          required: !!p.required,
        };
        if (p.required) required_fields.push(p.name);
        params.push({ name: p.name, in: p.in, required: !!p.required, schema: rules[fp] });
      }

      const rb = op.requestBody ? resolveRef(doc, op.requestBody) : null;
      const jsonContent = rb?.content?.['application/json'];
      if (jsonContent?.schema) {
        const bodySchema = resolveRef(doc, jsonContent.schema);
        const reqNames: string[] = Array.isArray(bodySchema.required) ? bodySchema.required : [];
        const before = new Set(Object.keys(rules));
        flattenSchema(doc, bodySchema, 'body', rules);
        for (const [k, r] of Object.entries(rules)) {
          if (before.has(k)) continue;
          const leaf = k.split('.').pop() || '';
          if (reqNames.includes(leaf) && r.required) required_fields.push(leaf);
        }
      }

      const responses: NonNullable<EndpointSpec['responses']> = {};
      for (const [code, rRaw] of Object.entries<any>(op.responses || {})) {
        const r = resolveRef(doc, rRaw);
        const sc = r?.content?.['application/json']?.schema;
        responses[code] = { description: r?.description, schema: sc };
      }

      const signature = JSON.stringify({ path, method, rules });
      endpoints.push({
        endpoint_id: `ep_${String(idx).padStart(2, '0')}`,
        path,
        method,
        summary: op.summary || op.operationId || `${method} ${path}`,
        operation_id: op.operationId,
        tags: op.tags || [],
        required_fields,
        rules,
        params,
        responses,
        rule_hash: pseudoHash(signature),
      });
    }
  }
  if (!endpoints.length) return null;
  return {
    name: doc.info?.title || 'Imported Swagger V1',
    version: doc.info?.version || 'V1',
    endpoints,
  };
}

export function runLocalValidationGate(spec: DeclarativeTestSpec, endpoints: EndpointSpec[]): { validation_status: ValidationStatus; validation_errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const warnings: ValidationError[] = [];

  if (!spec.test_id) errors.push({ code: 'MISSING_TEST_ID', field_path: 'test_id', message: 'Thiếu test_id.', severity: 'error' });
  if (!spec.title) warnings.push({ code: 'MISSING_TITLE', field_path: 'title', message: 'Thiếu title mô tả test case.', severity: 'warning' });
  if (!['positive', 'negative', 'boundary'].includes(spec.test_type)) {
    errors.push({ code: 'BAD_TEST_TYPE', field_path: 'test_type', message: `test_type phải là positive | negative | boundary.`, severity: 'error' });
  }

  const ep = endpoints.find((e) => e.endpoint_id === spec.endpoint_id);
  if (!ep) {
    errors.push({ code: 'ENDPOINT_NOT_FOUND', field_path: 'endpoint_id', message: `endpoint_id '${spec.endpoint_id}' không tồn tại trong Swagger V1.`, severity: 'error' });
  } else {
    if (spec.request?.method !== ep.method) {
      errors.push({ code: 'METHOD_MISMATCH', field_path: 'request.method', message: `Method ${spec.request?.method} không khớp Swagger (${ep.method}).`, severity: 'error' });
    }
    if (spec.request?.path !== ep.path) {
      warnings.push({ code: 'PATH_DIFF', field_path: 'request.path', message: `Path '${spec.request?.path}' khác Swagger (${ep.path}).`, severity: 'warning' });
    }
    if (spec.rule_hash && spec.rule_hash !== ep.rule_hash) {
      warnings.push({ code: 'RULE_HASH_MISMATCH', field_path: 'rule_hash', message: `rule_hash lệch với endpoint (Swagger hiện tại: ${ep.rule_hash}) — cần review do Swagger có thể đã đổi.`, severity: 'warning' });
    }
  }

  if (!spec.field_path) {
    errors.push({ code: 'MISSING_FIELD_PATH', field_path: 'field_path', message: 'Bắt buộc có metadata field_path (Guardrail #3).', severity: 'error' });
  } else if (ep && !ep.rules[spec.field_path]) {
    warnings.push({ code: 'FIELD_PATH_NOT_IN_SCHEMA', field_path: 'field_path', message: `field_path '${spec.field_path}' không có trong rules của ${ep.method} ${ep.path}.`, severity: 'warning' });
  }

  if (!spec.request?.method || !spec.request?.path) {
    errors.push({ code: 'MISSING_REQUEST', field_path: 'request', message: 'request.method và request.path là bắt buộc.', severity: 'error' });
  }
  const expected = spec.assertions?.expected_status;
  if (typeof expected !== 'number') {
    errors.push({ code: 'MISSING_EXPECTED_STATUS', field_path: 'assertions.expected_status', message: 'assertions.expected_status phải là số.', severity: 'error' });
  } else if (ep?.responses && Object.keys(ep.responses).length) {
    const documented = Object.keys(ep.responses);
    if (!documented.includes(String(expected)) && spec.test_type === 'positive') {
      warnings.push({ code: 'STATUS_NOT_DOCUMENTED', field_path: 'assertions.expected_status', message: `Expected status ${expected} chưa được khai báo trong responses của Swagger V1 (${documented.join(', ')}).`, severity: 'warning' });
    }
  }

  if (spec.test_type === 'positive' && ep && spec.request?.body && typeof spec.request.body === 'object') {
    const body = spec.request.body as Record<string, unknown>;
    for (const rf of ep.required_fields) {
      if (ep.rules[`body.${rf}`] && !(rf in body)) {
        errors.push({ code: 'MISSING_REQUIRED_FIELD', field_path: `body.${rf}`, message: `Positive test thiếu field bắt buộc '${rf}'.`, severity: 'error' });
      }
    }
  }

  if (spec.test_type === 'boundary' && ep && spec.field_path && spec.request?.body && typeof spec.request.body === 'object') {
    const rule = ep.rules[spec.field_path];
    const leaf = spec.field_path.includes('.') ? spec.field_path.split('.').pop()! : spec.field_path;
    const val = (spec.request.body as Record<string, unknown>)[leaf];
    if (rule && typeof val === 'number') {
      if ((rule.min !== undefined && val === rule.min) || (rule.max !== undefined && val === rule.max)) {
        warnings.push({ code: 'BOUNDARY_EDGE', field_path: spec.field_path, message: `Giá trị ${val} nằm đúng biên (min=${rule.min ?? '—'}, max=${rule.max ?? '—'}) — xác nhận lại nghiệp vụ.`, severity: 'warning' });
      }
    }
  }

  const validation_errors = [...errors, ...warnings];
  const validation_status: ValidationStatus = errors.length ? 'Invalid Schema' : warnings.length ? 'Warning' : 'Valid';
  return { validation_status, validation_errors };
}

function sampleValueForRule(rule: FieldRule | undefined, fieldName: string, mode: 'positive' | 'negative' | 'boundary'): unknown {
  const type = rule?.type || 'string';
  if (mode === 'negative') {
    if (rule?.enum?.length) return '__invalid_enum__';
    if (type === 'number' || type === 'integer') return (rule?.min ?? 0) - 1;
    if (type === 'string') return '!';
    return null;
  }
  if (mode === 'boundary') {
    if (type === 'number' || type === 'integer') return rule?.max !== undefined ? rule.max : rule?.min ?? 0;
    if (type === 'string') {
      if (rule?.maxLength) return 'A'.repeat(rule.maxLength);
      if (rule?.minLength) return 'A'.repeat(rule.minLength);
    }
    if (rule?.enum?.length) return rule.enum[rule.enum.length - 1];
  }
  if (rule?.enum?.length) return rule.enum[0];
  if (rule?.format === 'email') return 'demo.user@example.com';
  if (rule?.format === 'uuid') return '11111111-2222-3333-4444-555555555555';
  if (type === 'integer' || type === 'number') return rule?.min !== undefined ? Math.max(rule.min, 1) : 10;
  if (type === 'boolean') return true;
  if (type === 'string') return fieldName.includes('name') ? 'Sample Name' : 'sample-value';
  return 'sample';
}

function buildBodyFromEndpoint(ep: EndpointSpec, mode: 'positive' | 'negative' | 'boundary', overrideField?: string): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const [fp, rule] of Object.entries(ep.rules)) {
    if (!fp.startsWith('body.')) continue;
    const parts = fp.split('.');
    if (parts.length !== 2) continue;
    const name = parts[1];
    const isTarget = overrideField === fp;
    body[name] = sampleValueForRule(rule, name, isTarget ? mode : 'positive');
  }
  return body;
}

function generateForEndpoint(ep: EndpointSpec, types: TestType[], startSeq: number): TestCase[] {
  const out: TestCase[] = [];
  let seq = startSeq;
  const bodyFields = Object.keys(ep.rules).filter((k) => k.startsWith('body.'));
  const mainField = bodyFields[0] || Object.keys(ep.rules)[0] || '';

  const make = (type: TestType, fieldPath: string, title: string, expected: number) => {
    seq += 1;
    const isBodyTarget = fieldPath.startsWith('body.');
    const overrideField = type === 'positive' ? undefined : fieldPath;
    const request: DeclarativeTestSpec['request'] = {
      method: ep.method,
      path: ep.path,
      headers: ep.tags?.includes('Products') && ep.method === 'POST' ? { Authorization: 'Bearer {{token}}', 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' },
    };
    if (ep.method !== 'GET' && ep.method !== 'DELETE' && bodyFields.length) {
      request.body = buildBodyFromEndpoint(ep, type, overrideField?.startsWith('body.') ? overrideField : undefined);
      if (!isBodyTarget && type !== 'positive') {
      }
    }
    const spec: DeclarativeTestSpec = {
      test_id: `tc_${String(seq).padStart(2, '0')}_${ep.endpoint_id}_${type.charAt(0)}`,
      endpoint_id: ep.endpoint_id,
      field_path: fieldPath,
      rule_hash: ep.rule_hash,
      test_type: type,
      title,
      request,
      extract_vars: type === 'positive' && ep.method === 'POST' ? { created_id: '$.id' } : {},
      assertions: {
        expected_status: expected,
        schema_check: true,
        business_check:
          type === 'positive' && ep.method === 'POST' && ep.path.includes('products')
            ? { method: 'GET', path: `${ep.path}/{{created_id}}`, expected_status: 200 }
            : null,
      },
      teardown:
        type === 'positive' && ep.method === 'POST' && ep.path.includes('products')
          ? { method: 'DELETE', path: `${ep.path}/{{created_id}}` }
          : null,
    };
    const gate = runLocalValidationGate(spec, mockState.spec.endpoints);
    out.push({ ...spec, ...gate, updated_at: new Date().toISOString() });
  };

  const okStatus = Number(Object.keys(ep.responses || {})[0] || 200);
  for (const t of types) {
    if (t === 'positive') {
      make('positive', mainField, `${ep.method} ${ep.path} — happy path`, okStatus);
    } else if (t === 'negative') {
      if (bodyFields.length) {
        make('negative', bodyFields[0], `${ep.method} ${ep.path} — ${bodyFields[0]} invalid`, 422);
      } else if (mainField) {
        make('negative', mainField, `${ep.method} ${ep.path} — ${mainField} invalid`, 422);
      }
    } else if (t === 'boundary') {
      const numericField = bodyFields.find((f) => ep.rules[f].type === 'number' || ep.rules[f].type === 'integer') || bodyFields[0] || mainField;
      if (numericField) make('boundary', numericField, `${ep.method} ${ep.path} — ${numericField} at boundary`, okStatus);
    }
  }
  return out;
}

export const api = {
  async importSwagger(payload: SwaggerImportRequest): Promise<SwaggerImportResponse> {
    if (!USE_MOCK) return request<SwaggerImportResponse>('/api/swagger/import', { method: 'POST', body: JSON.stringify(payload) });
    await delay(450);
    const parsed = parseSwaggerText(payload.content);
    let endpoints = parsed?.endpoints;
    let name = parsed?.name || payload.name || 'Swagger V1 (sample)';
    let version = parsed?.version || 'V1';
    if (!endpoints) {
      endpoints = JSON.parse(JSON.stringify(mockSwagger.endpoints)) as EndpointSpec[];
      name = payload.name || mockSwagger.name;
      version = mockSwagger.version;
    }
    const spec_id = `spec_v1_${pseudoHash(name + endpoints.length).slice(7, 13)}`;
    mockState.spec = { spec_id, name, version, endpoints_count: endpoints.length, endpoints };
    lsWrite(LS_KEYS.swagger, mockState.spec);
    return mockState.spec;
  },

  async getEndpoints(spec_id?: string): Promise<{ spec_id: string; endpoints: EndpointSpec[] }> {
    if (!USE_MOCK) {
      const qs = spec_id ? `?spec_id=${encodeURIComponent(spec_id)}` : '';
      const data = await request<any>(`/api/endpoints${qs}`);
      return { spec_id: spec_id || mockState.spec.spec_id, endpoints: Array.isArray(data) ? data : data.endpoints || [] };
    }
    await delay(150);
    return { spec_id: mockState.spec.spec_id, endpoints: mockState.spec.endpoints };
  },

  async getSpecInfo(): Promise<{ spec_id: string; name: string; version: string; endpoints_count: number }> {
    if (!USE_MOCK) {
      return { spec_id: mockState.spec.spec_id, name: 'Swagger V1', version: 'V1', endpoints_count: mockState.spec.endpoints_count };
    }
    return {
      spec_id: mockState.spec.spec_id,
      name: mockState.spec.name || 'Swagger V1',
      version: mockState.spec.version || 'V1',
      endpoints_count: mockState.spec.endpoints.length,
    };
  },

  async generateTests(payload: GenerateTestsRequest): Promise<GenerateTestsResponse> {
    if (!USE_MOCK) return request<GenerateTestsResponse>('/api/tests/generate', { method: 'POST', body: JSON.stringify(payload) });
    await delay(1200);
    const types: TestType[] = payload.test_types?.length ? payload.test_types : ['positive', 'negative', 'boundary'];
    const targetIds = payload.endpoint_ids?.length ? payload.endpoint_ids : mockState.spec.endpoints.map((e) => e.endpoint_id);
    let seq = mockState.testCases.length;
    const fresh: TestCase[] = [];
    for (const ep of mockState.spec.endpoints.filter((e) => targetIds.includes(e.endpoint_id))) {
      const generated = generateForEndpoint(ep, types, seq);
      seq += generated.length;
      fresh.push(...generated);
    }
    const replacedIds = new Set(fresh.map((t) => t.endpoint_id));
    mockState.testCases = [...mockState.testCases.filter((t) => !replacedIds.has(t.endpoint_id)), ...fresh];
    lsWrite(LS_KEYS.testCases, mockState.testCases);
    return {
      spec_id: payload.spec_id,
      test_cases: fresh,
      healed_count: fresh.filter((t) => t.validation_status !== 'Invalid Schema').length > 0 ? 1 : 0,
    };
  },

  async validateTests(payload: ValidateTestsRequest): Promise<ValidateTestsResponse> {
    if (!USE_MOCK) return request<ValidateTestsResponse>('/api/tests/validate', { method: 'POST', body: JSON.stringify(payload) });
    await delay(350);
    const results: ValidationResultItem[] = [];
    if (payload.spec) {
      const gate = runLocalValidationGate(payload.spec, mockState.spec.endpoints);
      results.push({ test_id: payload.spec.test_id, ...gate });
    } else if (payload.test_case_ids?.length) {
      for (const id of payload.test_case_ids) {
        const tc = mockState.testCases.find((t) => t.test_id === id);
        if (!tc) continue;
        const gate = runLocalValidationGate(tc, mockState.spec.endpoints);
        tc.validation_status = gate.validation_status;
        tc.validation_errors = gate.validation_errors;
        tc.updated_at = new Date().toISOString();
        results.push({ test_id: id, ...gate });
      }
      lsWrite(LS_KEYS.testCases, mockState.testCases);
    }
    return { results };
  },

  async updateTest(test_id: string, spec: DeclarativeTestSpec): Promise<TestCase> {
    if (!USE_MOCK) {
      return request<TestCase>(`/api/tests/${encodeURIComponent(test_id)}`, { method: 'PUT', body: JSON.stringify(spec) });
    }
    await delay(250);
    const gate = runLocalValidationGate(spec, mockState.spec.endpoints);
    const updated: TestCase = {
      ...spec,
      test_id: spec.test_id || test_id,
      validation_status: gate.validation_status,
      validation_errors: gate.validation_errors,
      updated_at: new Date().toISOString(),
    };
    const idx = mockState.testCases.findIndex((t) => t.test_id === test_id);
    if (idx >= 0) mockState.testCases[idx] = updated;
    else mockState.testCases.unshift(updated);
    lsWrite(LS_KEYS.testCases, mockState.testCases);
    return updated;
  },

  async getTestCases(): Promise<TestCase[]> {
    if (!USE_MOCK) {
      const data = await request<any>(`/api/tests?spec_id=${encodeURIComponent(mockState.spec.spec_id)}`);
      return Array.isArray(data) ? data : data.test_cases || [];
    }
    await delay(120);
    return mockState.testCases;
  },

  async executeRun(payload: ExecuteRunRequest): Promise<ExecuteRunResponse> {
    if (!USE_MOCK) return request<ExecuteRunResponse>('/api/runs/execute', { method: 'POST', body: JSON.stringify(payload) });
    await delay(1600);
    const selected = mockState.testCases.filter((t) => payload.test_case_ids.includes(t.test_id));
    const allResults = (mockRunResults as any).results as ExecuteRunResponse['results'];
    const results = selected.map((tc) => {
      const found = allResults.find((r) => r.test_id === tc.test_id);
      if (found) return { ...found, test_title: tc.title, endpoint_id: tc.endpoint_id, test_type: tc.test_type };
      return {
        run_batch_id: 'batch_live',
        test_id: tc.test_id,
        test_title: tc.title,
        endpoint_id: tc.endpoint_id,
        test_type: tc.test_type,
        overall_status: 'PASS' as const,
        tiers: {
          http_status: { passed: true, expected: tc.assertions.expected_status, actual: tc.assertions.expected_status },
          response_schema: { passed: true, errors: [] },
          business_state: { passed: true, detail: tc.assertions.business_check ? `${tc.assertions.business_check.method} ${tc.assertions.business_check.path} → ${tc.assertions.business_check.expected_status}` : 'No business state check configured — skipped' },
        },
        teardown_status: tc.teardown ? 'CLEANED' : 'NOT_REQUIRED',
        teardown_detail: tc.teardown ? `${tc.teardown.method} ${tc.teardown.path} → 204` : undefined,
        latency_ms: 80 + Math.floor(Math.random() * 140),
        request_sent: { method: tc.request.method, url: `${payload.target_base_url}${tc.request.path}`, headers: tc.request.headers, body: tc.request.body },
        response_received: { status_code: tc.assertions.expected_status, body: { ok: true } },
        executed_at: new Date().toISOString(),
      };
    });
    const pass = results.filter((r) => r.overall_status === 'PASS').length;
    const fail = results.filter((r) => r.overall_status === 'FAIL').length;
    const error = results.filter((r) => r.overall_status === 'ERROR').length;
    const coveredEpisode = new Set(results.map((r) => r.endpoint_id));
    const epTotal = mockState.spec.endpoints.length || 1;
    const coveragePct = Math.round((coveredEpisode.size / epTotal) * 1000) / 10;
    const response: ExecuteRunResponse = {
      run_batch_id: `batch_${Date.now().toString(36)}`,
      summary: {
        total: results.length,
        pass,
        fail,
        error,
        pass_rate_pct: results.length ? Math.round((pass / results.length) * 1000) / 10 : 0,
        coverage_pct: coveragePct,
      },
      results,
    };
    lsWrite(LS_KEYS.lastRun, { request: payload, response, ts: Date.now() });
    mockState.lastRun = response;
    mockState.lastRunRequest = payload;
    return response;
  },

  /** GET /api/runs/{batch_id}/coverage */
  async getCoverage(batch_id: string): Promise<CoverageReport> {
    if (!USE_MOCK) return request<CoverageReport>(`/api/runs/${encodeURIComponent(batch_id)}/coverage`);
    await delay(150);
    const last = mockState.lastRun;
    if (last) {
      const covered = Array.from(new Set(last.results.map((r) => r.endpoint_id).filter(Boolean))) as string[];
      const allIds = mockState.spec.endpoints.map((e) => e.endpoint_id);
      const uncovered = allIds.filter((id) => !covered.includes(id));
      const dist: CoverageReport['distribution'] = {
        positive: { total: 0, passed: 0, failed: 0 },
        negative: { total: 0, passed: 0, failed: 0 },
        boundary: { total: 0, passed: 0, failed: 0 },
      };
      for (const r of last.results) {
        const t = r.test_type || 'positive';
        dist[t].total += 1;
        if (r.overall_status === 'PASS') dist[t].passed += 1;
        else dist[t].failed += 1;
      }
      return {
        run_batch_id: last.run_batch_id,
        endpoint_coverage_pct: Math.round((covered.length / Math.max(allIds.length, 1)) * 1000) / 10,
        method_coverage_pct: Math.round((new Set(last.results.map((r) => mockState.spec.endpoints.find((e) => e.endpoint_id === r.endpoint_id)?.method).filter(Boolean)).size / Math.max(new Set(mockState.spec.endpoints.map((e) => e.method)).size, 1)) * 1000) / 10,
        summary: last.summary,
        covered_endpoints: covered,
        uncovered_endpoints: uncovered,
        distribution: dist,
        results: last.results,
        generated_at: new Date().toISOString(),
      };
    }
    return JSON.parse(JSON.stringify(mockCoverage)) as CoverageReport;
  },

  async getSampleRun(): Promise<ExecuteRunResponse> {
    await delay(100);
    return JSON.parse(JSON.stringify(mockRunResults)) as ExecuteRunResponse;
  },
};
