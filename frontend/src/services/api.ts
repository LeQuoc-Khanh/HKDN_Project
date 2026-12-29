import type {
  DeclarativeTestSpec,
  EndpointSpec,
  RunBatchSummary,
  RunExecuteResponse,
  SwaggerImportResponse,
  SwaggerSpecSummary,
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

  generateTests: (specId: string, endpointIds: string[]) =>
    request<DeclarativeTestSpec[]>("/api/tests/generate", {
      method: "POST",
      body: JSON.stringify({ spec_id: specId, endpoint_ids: endpointIds }),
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
