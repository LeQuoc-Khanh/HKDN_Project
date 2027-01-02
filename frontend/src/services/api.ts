import type {
  AiSkillInfo,
  DeclarativeTestSpec,
  EndpointSpec,
  RunBatchSummary,
  RunExecuteResponse,
  SrsMappingResponse,
  SrsTestCoverageResponse,
  SwaggerImportResponse,
  SwaggerSpecSummary,
  TestReviewResponse,
} from "../types/contracts";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
    ...options,
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      detail = errBody.detail || JSON.stringify(errBody);
    } catch {
      detail = (await res.text()) || detail;
    }
    throw new Error(detail);
  }

  return res.json() as Promise<T>;
}

export const api = {
  checkHealth: () => request<{ status: string; service: string }>("/health"),

  listSkills: () => request<{ skills: AiSkillInfo[] }>("/api/skills"),

  getSrsSample: () =>
    request<{ srs_name: string; srs_content: string }>("/api/swagger/srs-sample"),

  parseSrsFile: (payload: { filename: string; content_base64: string }) =>
    request<{ srs_name: string; srs_content: string; char_count: number }>(
      "/api/swagger/parse-srs-file",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  listSpecs: () => request<SwaggerSpecSummary[]>("/api/swagger/specs"),

  importSwagger: (payload: {
    source_type: "url" | "file";
    name?: string;
    content: string;
  }) =>
    request<SwaggerImportResponse>("/api/swagger/import", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getSpecEndpoints: (specId: string) =>
    request<EndpointSpec[]>(`/api/swagger/${specId}/endpoints`),

  getSrsMapping: (specId: string) =>
    request<SrsMappingResponse | null>(`/api/swagger/${specId}/srs-mapping`),

  getSrsCoverage: (specId: string) =>
    request<SrsTestCoverageResponse | null>(`/api/swagger/${specId}/srs-coverage`),

  analyzeSrsMapping: (
    specId: string,
    payload: { srs_name: string; srs_content: string }
  ) =>
    request<SrsMappingResponse>(`/api/swagger/${specId}/srs-mapping`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  reviewTests: (specId: string, testCaseIds: string[]) =>
    request<TestReviewResponse>("/api/tests/review", {
      method: "POST",
      body: JSON.stringify({ spec_id: specId, test_case_ids: testCaseIds }),
    }),

  exportPlaywright: async (payload: {
    spec_id: string;
    test_case_ids: string[];
    target_base_url?: string;
  }) => {
    const res = await fetch(`${API_BASE}/api/tests/export/playwright`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errBody = await res.json();
        detail = errBody.detail || JSON.stringify(errBody);
      } catch {
        detail = (await res.text()) || detail;
      }
      throw new Error(detail);
    }
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || "api_tests.spec.ts";
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { filename };
  },

  generateTests: (
    specId: string,
    endpointIds: string[],
    options?: {
      srs_content?: string;
      srs_name?: string;
      enforce_srs_coverage?: boolean;
      replace_existing?: boolean;
    }
  ) =>
    request<DeclarativeTestSpec[]>("/api/tests/generate", {
      method: "POST",
      body: JSON.stringify({
        spec_id: specId,
        endpoint_ids: endpointIds,
        replace_existing: options?.replace_existing ?? true,
        srs_content: options?.srs_content,
        srs_name: options?.srs_name,
        enforce_srs_coverage: options?.enforce_srs_coverage ?? true,
      }),
    }),

  validateTests: (testCaseIds: string[]) =>
    request<DeclarativeTestSpec[]>("/api/tests/validate", {
      method: "POST",
      body: JSON.stringify({ test_case_ids: testCaseIds }),
    }),

  listTests: (params?: {
    spec_id?: string;
    endpoint_id?: string;
    test_type?: string;
    validation_status?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.spec_id) qs.set("spec_id", params.spec_id);
    if (params?.endpoint_id) qs.set("endpoint_id", params.endpoint_id);
    if (params?.test_type) qs.set("test_type", params.test_type);
    if (params?.validation_status) qs.set("validation_status", params.validation_status);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request<DeclarativeTestSpec[]>(`/api/tests${suffix}`);
  },

  updateTest: (testId: string, spec: DeclarativeTestSpec) =>
    request<DeclarativeTestSpec>(`/api/tests/${testId}`, {
      method: "PUT",
      body: JSON.stringify(spec),
    }),

  deleteTest: (testId: string) =>
    request<{ deleted: boolean; test_id: string }>(`/api/tests/${testId}`, {
      method: "DELETE",
    }),

  bulkDeleteTests: (testCaseIds: string[]) =>
    request<{ deleted_count: number }>("/api/tests/bulk-delete", {
      method: "POST",
      body: JSON.stringify({ test_case_ids: testCaseIds }),
    }),

  listRuns: () => request<RunBatchSummary[]>("/api/runs"),

  executeRun: (payload: {
    spec_id: string;
    test_case_ids: string[];
    target_base_url?: string;
  }) =>
    request<RunExecuteResponse>("/api/runs/execute", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getRunBatch: (runBatchId: string) =>
    request<RunExecuteResponse>(`/api/runs/${runBatchId}`),
};
