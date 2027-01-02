import json
from collections import defaultdict
from typing import Dict, List, Optional

from app.core.config import settings
from app.db import crud
from app.db.models import EndpointModel, TestCaseModel
from app.schemas.contracts import DeclarativeTestSpec


def _ts_str(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def export_playwright_script(
    spec_name: str,
    test_rows: List[TestCaseModel],
    endpoints: List[EndpointModel],
    target_base_url: Optional[str] = None,
) -> str:
    """
    Generate a clean, self-contained @playwright/test TypeScript file (.spec.ts)
    grouped by API endpoint, with self-provisioning prerequisites, 3-tier assertions,
    and finally-block teardown so teams can maintain and run tests locally.
    """
    base_url = (target_base_url or settings.TARGET_BACKEND_V1_URL).strip().rstrip("/")
    ep_map: Dict[str, EndpointModel] = {e.id: e for e in endpoints}

    grouped: Dict[str, List[DeclarativeTestSpec]] = defaultdict(list)
    for row in test_rows:
        tc = crud.to_declarative_test_spec(row)
        ep = ep_map.get(row.endpoint_id)
        group_key = f"{ep.method} {ep.path}" if ep else f"{tc.request.method} {tc.request.path}"
        grouped[group_key].append(tc)

    lines: List[str] = [
        "/**",
        f" * Auto-generated Playwright API Test Suite — {spec_name}",
        f" * Total tests: {len(test_rows)} | Grouped across {len(grouped)} API endpoints",
        " *",
        " * Local Usage:",
        " *   npm init -y && npm i -D @playwright/test",
        f" *   BASE_URL={base_url} npx playwright test",
        " */",
        "import { test, expect } from '@playwright/test';",
        "import crypto from 'crypto';",
        "",
        f"const BASE_URL = (process.env.BASE_URL || {_ts_str(base_url)}).replace(/\\/+$/, '');",
        "let runCounter = 0;",
        "",
        "function createRuntimeContext(): Record<string, any> {",
        "  runCounter += 1;",
        "  const ts = `${Date.now()}_${runCounter}`;",
        "  return {",
        "    timestamp: ts,",
        "    uuid: crypto.randomUUID(),",
        "    unique_email: `pw.${ts}@example.com`,",
        "  };",
        "}",
        "",
        "function renderTemplate(value: any, ctx: Record<string, any>): any {",
        "  if (typeof value === 'string') {",
        "    const exact = value.trim().match(/^\\{\\{\\s*([a-zA-Z0-9_.-]+)\\s*\\}\\}$/);",
        "    if (exact && exact[1] in ctx) return ctx[exact[1]];",
        "    return value.replace(/\\{\\{\\s*([a-zA-Z0-9_.-]+)\\s*\\}\\}/g, (m, k) =>",
        "      k in ctx ? String(ctx[k]) : m",
        "    );",
        "  }",
        "  if (Array.isArray(value)) return value.map((item) => renderTemplate(item, ctx));",
        "  if (value && typeof value === 'object') {",
        "    const out: Record<string, any> = {};",
        "    for (const [k, v] of Object.entries(value)) out[k] = renderTemplate(v, ctx);",
        "    return out;",
        "  }",
        "  return value;",
        "}",
        "",
        "function lookupPath(data: any, expr: string): any {",
        "  if (data === null || data === undefined || !expr) return undefined;",
        "  const clean = expr.trim().replace(/^\\$\\.?/, '').replace(/\\[(\\d+)\\]/g, '.$1');",
        "  if (!clean) return data;",
        "  let cur: any = data;",
        "  for (const part of clean.split('.').filter(Boolean)) {",
        "    if (cur === null || cur === undefined) return undefined;",
        "    cur = cur[part];",
        "  }",
        "  return cur;",
        "}",
        "",
        "function parseAction(action: string): [string, string] {",
        "  const parts = action.trim().split(/\\s+/, 2);",
        "  return [parts[0].toUpperCase(), parts[1] || '/'];",
        "}",
        "",
        "async function safeJson(resp: any): Promise<any> {",
        "  try { return await resp.json(); } catch { return await resp.text(); }",
        "}",
        "",
    ]

    for group_name, group_tests in grouped.items():
        lines.append(f"test.describe({_ts_str(group_name)}, () => {{")
        for tc in group_tests:
            req_tag = f"[{tc.requirement_id}] " if tc.requirement_id else ""
            test_name = f"{req_tag}[{tc.test_type.upper()}] {tc.title}"
            tc_json = json.dumps(tc.model_dump(mode="json"), ensure_ascii=False, indent=2)
            indented_spec = "\n".join("    " + ln for ln in tc_json.splitlines())

            lines.extend(
                [
                    f"  test({_ts_str(test_name)}, async ({{ request }}) => {{",
                    "    const ctx = createRuntimeContext();",
                    "    const spec: any =",
                    f"{indented_spec};",
                    "",
                    "    try {",
                    "      // 1. Self-provisioning prerequisites",
                    "      for (const step of spec.prerequisites || []) {",
                    "        const [pMethod, pRawPath] = parseAction(step.action);",
                    "        const pPath = String(renderTemplate(pRawPath, ctx));",
                    "        const pHeaders = renderTemplate(step.headers || {}, ctx);",
                    "        const pBody = renderTemplate(step.body, ctx);",
                    "        const pResp = await request.fetch(`${BASE_URL}/${pPath.replace(/^\\/+/, '')}`, {",
                    "          method: pMethod,",
                    "          headers: pHeaders,",
                    "          data: pBody !== null && pBody !== undefined ? pBody : undefined,",
                    "        });",
                    "        expect(pResp.status(), `Prerequisite failed: ${pMethod} ${pPath}`).toBeLessThan(400);",
                    "        const pData = await safeJson(pResp);",
                    "        for (const [varName, jp] of Object.entries(step.extract || {})) {",
                    "          const extracted = lookupPath(pData, String(jp));",
                    "          if (extracted !== undefined) ctx[varName] = extracted;",
                    "        }",
                    "      }",
                    "",
                    "      // 2. Main API request",
                    "      const reqPath = String(renderTemplate(spec.request.path, ctx));",
                    "      const reqHeaders = renderTemplate(spec.request.headers || {}, ctx);",
                    "      const reqQuery = renderTemplate(spec.request.query || {}, ctx);",
                    "      const reqBody = renderTemplate(spec.request.body, ctx);",
                    "      const resp = await request.fetch(`${BASE_URL}/${reqPath.replace(/^\\/+/, '')}`, {",
                    "        method: spec.request.method,",
                    "        headers: reqHeaders,",
                    "        params: Object.keys(reqQuery).length ? reqQuery : undefined,",
                    "        data: reqBody !== null && reqBody !== undefined ? reqBody : undefined,",
                    "      });",
                    "      const respBody = await safeJson(resp);",
                    "      const respHeaders = resp.headers();",
                    "",
                    "      for (const [varName, jp] of Object.entries(spec.extract_vars || {})) {",
                    "        const extracted = lookupPath(respBody, String(jp));",
                    "        if (extracted !== undefined) ctx[varName] = extracted;",
                    "      }",
                    "",
                    "      // 3. Tier 1: HTTP Status Assertion",
                    "      expect(resp.status()).toBe(spec.assertions.expected_status);",
                    "",
                    "      // 4. Tier 3a: Main Response Headers & SRS Body Fields (Location, error.code)",
                    "      for (const [hKey, hExp] of Object.entries(spec.assertions.expected_headers || {})) {",
                    "        const actualHeader = respHeaders[hKey.toLowerCase()];",
                    "        const expVal = renderTemplate(hExp, ctx);",
                    "        if (expVal === '__not_null__') {",
                    "          expect(actualHeader, `Missing header ${hKey}`).toBeTruthy();",
                    "        } else {",
                    "          expect(actualHeader).toBe(String(expVal));",
                    "        }",
                    "      }",
                    "      for (const [fKey, fExp] of Object.entries(spec.assertions.expected_body_fields || {})) {",
                    "        const actualField = lookupPath(respBody, fKey);",
                    "        const expVal = renderTemplate(fExp, ctx);",
                    "        if (expVal === '__not_null__') {",
                    "          expect(actualField, `Expected non-null ${fKey}`).not.toBeNull();",
                    "          expect(actualField, `Missing ${fKey}`).toBeDefined();",
                    "        } else {",
                    "          expect(actualField).toEqual(expVal);",
                    "        }",
                    "      }",
                    "",
                    "      // 5. Tier 3b: Business State Follow-up Verification",
                    "      if (spec.assertions.business_check) {",
                    "        const bc = spec.assertions.business_check;",
                    "        const bcPath = String(renderTemplate(bc.path, ctx));",
                    "        const bcResp = await request.fetch(`${BASE_URL}/${bcPath.replace(/^\\/+/, '')}`, {",
                    "          method: bc.method || 'GET',",
                    "        });",
                    "        expect(bcResp.status()).toBe(bc.expected_status);",
                    "        const bcData = await safeJson(bcResp);",
                    "        for (const [k, v] of Object.entries(renderTemplate(bc.expected_fields || {}, ctx))) {",
                    "          const actualVal = lookupPath(bcData, k);",
                    "          if (v === '__not_null__') expect(actualVal).not.toBeNull();",
                    "          else expect(actualVal).toEqual(v);",
                    "        }",
                    "      }",
                    "    } finally {",
                    "      // 6. Mandatory Teardown Cleanup",
                    "      if (spec.teardown) {",
                    "        const tdPath = String(renderTemplate(spec.teardown.path, ctx));",
                    "        if (!tdPath.includes('{{')) {",
                    "          await request.fetch(`${BASE_URL}/${tdPath.replace(/^\\/+/, '')}`, {",
                    "            method: spec.teardown.method || 'POST',",
                    "            headers: renderTemplate(spec.teardown.headers || {}, ctx),",
                    "          });",
                    "        }",
                    "      }",
                    "    }",
                    "  });",
                    "",
                ]
            )
        lines.append("});")
        lines.append("")

    return "\n".join(lines)
