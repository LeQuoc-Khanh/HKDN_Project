import itertools
from contextlib import asynccontextmanager
import re
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

import httpx
from jsonpath_ng import parse as jsonpath_parse
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db import crud
from app.db.models import TestCaseModel
from app.schemas.contracts import (
    BusinessStateTier,
    ExecutionResult,
    ExecutionTiers,
    FailureCategory,
    HttpStatusTier,
    ResponseSchemaTier,
    RunExecuteResponse,
    RunSummary,
)
from app.services import assertions

try:
    from app.services import coverage
except ImportError:
    coverage = None  # type: ignore[assignment]

TEMPLATE_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}")
_COUNTER = itertools.count(1)


def render_template(value: Any, ctx: Dict[str, Any]) -> Any:
    """Recursively replace {{var}} tokens in strings, dicts, and lists."""
    if isinstance(value, str):
        exact = TEMPLATE_RE.fullmatch(value.strip())
        if exact:
            key = exact.group(1)
            if key in ctx:
                return ctx[key]
            return value

        def _repl(match: re.Match[str]) -> str:
            key = match.group(1)
            return str(ctx[key]) if key in ctx else match.group(0)

        return TEMPLATE_RE.sub(_repl, value)

    if isinstance(value, dict):
        return {k: render_template(v, ctx) for k, v in value.items()}

    if isinstance(value, list):
        return [render_template(item, ctx) for item in value]

    return value


def extract_jsonpath(data: Any, expr: str) -> Any:
    if data is None or not expr:
        return None
    normalized = expr.strip()
    if not normalized.startswith("$"):
        normalized = f"$.{normalized.lstrip('.')}"
    try:
        matches = jsonpath_parse(normalized).find(data)
        if matches:
            return matches[0].value
    except Exception:
        return None
    return None


def _parse_action(action: str) -> Tuple[str, str]:
    parts = action.strip().split(None, 1)
    if len(parts) != 2:
        raise ValueError(f"Prerequisite action không hợp lệ: '{action}' (cần dạng 'METHOD /path')")
    return parts[0].upper(), parts[1].strip()


def _safe_json(resp: httpx.Response) -> Any:
    try:
        return resp.json()
    except ValueError:
        return resp.text


def _has_unresolved_vars(obj: Any) -> List[str]:
    found: List[str] = []
    if isinstance(obj, str):
        found.extend(TEMPLATE_RE.findall(obj))
    elif isinstance(obj, dict):
        for v in obj.values():
            found.extend(_has_unresolved_vars(v))
    elif isinstance(obj, list):
        for item in obj:
            found.extend(_has_unresolved_vars(item))
    return sorted(set(found))


async def execute_single_test(
    client: httpx.AsyncClient,
    base_url: str,
    run_batch_id: str,
    test_row: TestCaseModel,
) -> ExecutionResult:
    test_spec = crud.to_declarative_test_spec(test_row)
    response_schemas: Dict[str, Any] = (
        (test_row.endpoint.rules_json or {}).get("_response_schemas", {})
        if test_row.endpoint
        else {}
    )

    seq = next(_COUNTER)
    ts = f"{int(time.time() * 1000)}_{seq}"
    ctx: Dict[str, Any] = {
        "timestamp": ts,
        "uuid": str(uuid.uuid4()),
        "unique_email": f"qa.{ts}@example.com",
    }

    teardown_status: str = "SKIPPED"
    request_sent: Optional[Dict[str, Any]] = None
    response_received: Optional[Dict[str, Any]] = None
    latency_ms = 0

    try:
        # 1. Execute prerequisite steps sequentially
        for idx, step in enumerate(test_spec.prerequisites):
            try:
                p_method, p_raw_path = _parse_action(step.action)
            except ValueError as exc:
                return _error_result(
                    run_batch_id=run_batch_id,
                    test_id=test_row.id,
                    expected_status=test_spec.assertions.expected_status,
                    message=str(exc),
                    failure_category="SETUP_ERROR",
                )

            p_path = str(render_template(p_raw_path, ctx))
            p_headers = render_template(step.headers or {}, ctx)
            p_body = render_template(step.body, ctx)

            unresolved_p = _has_unresolved_vars({"path": p_path, "body": p_body})
            if unresolved_p:
                return _error_result(
                    run_batch_id=run_batch_id,
                    test_id=test_row.id,
                    expected_status=test_spec.assertions.expected_status,
                    message=(
                        f"SETUP_ERROR: Prerequisite #{idx + 1} ({p_method} {p_path}) "
                        f"thiếu biến động chưa được trích xuất: {', '.join(unresolved_p)}"
                    ),
                    failure_category="SETUP_ERROR",
                )

            p_url = f"{base_url.rstrip('/')}/{p_path.lstrip('/')}"
            try:
                p_resp = await client.request(
                    p_method,
                    p_url,
                    headers=p_headers,
                    json=p_body if p_body is not None else None,
                )
            except httpx.HTTPError as exc:
                return _error_result(
                    run_batch_id=run_batch_id,
                    test_id=test_row.id,
                    expected_status=test_spec.assertions.expected_status,
                    message=f"SETUP_ERROR: Prerequisite #{idx + 1} ({p_method} {p_path}) lỗi mạng: {exc}",
                    failure_category="SETUP_ERROR",
                )

            p_json = _safe_json(p_resp)
            if p_resp.status_code >= 400:
                return _error_result(
                    run_batch_id=run_batch_id,
                    test_id=test_row.id,
                    expected_status=test_spec.assertions.expected_status,
                    message=(
                        f"SETUP_ERROR: Prerequisite #{idx + 1} ({p_method} {p_path}) "
                        f"thất bại với HTTP {p_resp.status_code}"
                    ),
                    failure_category="SETUP_ERROR",
                    request_sent={"method": p_method, "url": p_url, "body": p_body},
                    response_received={"status_code": p_resp.status_code, "body": p_json},
                )

            for var_name, jp_expr in (step.extract or {}).items():
                val = extract_jsonpath(p_json, jp_expr)
                if val is not None:
                    ctx[var_name] = val

        # 2. Execute main request
        req_path = str(render_template(test_spec.request.path, ctx))
        req_headers = render_template(test_spec.request.headers or {}, ctx)
        req_query = render_template(test_spec.request.query or {}, ctx)
        req_body = render_template(test_spec.request.body, ctx)

        unresolved_req = _has_unresolved_vars(
            {"path": req_path, "query": req_query, "body": req_body}
        )
        if unresolved_req:
            return _error_result(
                run_batch_id=run_batch_id,
                test_id=test_row.id,
                expected_status=test_spec.assertions.expected_status,
                message=(
                    f"SETUP_ERROR: Request chính còn biến chưa được trích xuất: {', '.join(unresolved_req)}"
                ),
                failure_category="SETUP_ERROR",
            )

        req_url = f"{base_url.rstrip('/')}/{req_path.lstrip('/')}"
        request_sent = {
            "method": test_spec.request.method,
            "url": req_url,
            "headers": req_headers,
            "query": req_query,
            "body": req_body,
        }

        started = time.perf_counter()
        try:
            resp = await client.request(
                test_spec.request.method,
                req_url,
                headers=req_headers,
                params=req_query or None,
                json=req_body if req_body is not None else None,
            )
        except httpx.HTTPError as exc:
            latency_ms = int((time.perf_counter() - started) * 1000)
            return _error_result(
                run_batch_id=run_batch_id,
                test_id=test_row.id,
                expected_status=test_spec.assertions.expected_status,
                message=f"Lỗi kết nối tới Backend V1: {exc}",
                failure_category="SETUP_ERROR",
                latency_ms=latency_ms,
                request_sent=request_sent,
            )

        latency_ms = int((time.perf_counter() - started) * 1000)
        resp_body = _safe_json(resp)
        resp_headers = dict(resp.headers)
        response_received = {
            "status_code": resp.status_code,
            "headers": resp_headers,
            "body": resp_body,
        }

        # Extract dynamic vars from main response
        for var_name, jp_expr in (test_spec.extract_vars or {}).items():
            val = extract_jsonpath(resp_body, jp_expr)
            if val is not None:
                ctx[var_name] = val

        # 3. Evaluate 3-Tier Assertions
        tier1 = assertions.evaluate_http_status(
            expected=test_spec.assertions.expected_status,
            actual=resp.status_code,
        )
        tier2 = assertions.evaluate_response_schema(
            actual_status=resp.status_code,
            actual_body=resp_body,
            response_schemas=response_schemas,
            schema_check=test_spec.assertions.schema_check,
        )

        has_main_checks = bool(
            test_spec.assertions.expected_headers or test_spec.assertions.expected_body_fields
        )
        main_check_errors = assertions.evaluate_main_response_checks(
            actual_headers=resp_headers,
            actual_body=resp_body,
            expected_headers=test_spec.assertions.expected_headers,
            expected_body_fields=test_spec.assertions.expected_body_fields,
            ctx=ctx,
            render_fn=render_template,
        )

        skip_tier3 = None
        if not tier1.passed and test_spec.assertions.business_check is not None:
            skip_tier3 = (
                f"Bỏ qua business_check vì HTTP status thực tế ({resp.status_code}) "
                f"không khớp kỳ vọng ({test_spec.assertions.expected_status})"
            )

        tier3 = await assertions.evaluate_business_state(
            client=client,
            base_url=base_url,
            business_check=test_spec.assertions.business_check,
            ctx=ctx,
            render_fn=render_template,
            skip_reason=skip_tier3,
            main_check_errors=main_check_errors,
            has_main_checks=has_main_checks,
        )

        passed_all = tier1.passed and tier2.passed and tier3.passed
        overall_status = "PASS" if passed_all else "FAIL"
        failure_category: FailureCategory = "NONE" if passed_all else "UNEXPECTED_FAILURE"

    finally:
        # 4. Always run Teardown cleanup if configured & variables resolved
        if test_spec.teardown is not None:
            td_path = str(render_template(test_spec.teardown.path, ctx))
            td_headers = render_template(test_spec.teardown.headers or {}, ctx)
            if "{{" not in td_path:
                td_url = f"{base_url.rstrip('/')}/{td_path.lstrip('/')}"
                try:
                    td_resp = await client.request(
                        test_spec.teardown.method,
                        td_url,
                        headers=td_headers,
                    )
                    teardown_status = "CLEANED" if td_resp.status_code < 400 else "FAILED"
                except httpx.HTTPError:
                    teardown_status = "FAILED"

    return ExecutionResult(
        run_batch_id=run_batch_id,
        test_id=test_row.id,
        overall_status=overall_status,  # type: ignore[arg-type]
        failure_category=failure_category,
        tiers=ExecutionTiers(
            http_status=tier1,
            response_schema=tier2,
            business_state=tier3,
        ),
        teardown_status=teardown_status,  # type: ignore[arg-type]
        latency_ms=latency_ms,
        request_sent=request_sent,
        response_received=response_received,
    )


def _error_result(
    run_batch_id: str,
    test_id: str,
    expected_status: int,
    message: str,
    failure_category: FailureCategory = "SETUP_ERROR",
    latency_ms: int = 0,
    request_sent: Optional[Dict[str, Any]] = None,
    response_received: Optional[Dict[str, Any]] = None,
) -> ExecutionResult:
    return ExecutionResult(
        run_batch_id=run_batch_id,
        test_id=test_id,
        overall_status="ERROR",
        failure_category=failure_category,
        tiers=ExecutionTiers(
            http_status=HttpStatusTier(passed=False, expected=expected_status, actual=None),
            response_schema=ResponseSchemaTier(passed=False, errors=[message]),
            business_state=BusinessStateTier(passed=False, detail=message),
        ),
        teardown_status="SKIPPED",
        latency_ms=latency_ms,
        request_sent=request_sent,
        response_received=response_received,
    )


class BatchClients:
    """Keep one idle client per app. Concurrent batches lease separate clients."""

    def __init__(self):
        self.idle: Optional[httpx.AsyncClient] = None

    @asynccontextmanager
    async def lease(self):
        client, self.idle = self.idle, None
        if client is None:
            client = httpx.AsyncClient(
                timeout=20.0, follow_redirects=True, verify=settings.TARGET_VERIFY_SSL,
                limits=httpx.Limits(max_keepalive_connections=8, keepalive_expiry=30),
            )
        try:
            yield client
        finally:
            client.cookies.clear()
            if self.idle is None:
                self.idle = client
            else:
                await client.aclose()

    async def aclose(self):
        if self.idle is not None:
            await self.idle.aclose()
            self.idle = None


async def execute_batch(
    db: Session,
    spec_id: str,
    test_rows: List[TestCaseModel],
    target_base_url: Optional[str] = None,
    *,
    baseline_batch_id: Optional[str] = None,
    clients: Optional[BatchClients] = None,
) -> RunExecuteResponse:
    base_url = (target_base_url or settings.TARGET_BACKEND_V1_URL).strip()
    regression = baseline_batch_id is not None
    prefix = "batch_v2" if regression else "batch"
    run_batch_id = f"{prefix}_{uuid.uuid4().hex[:12]}"

    results: List[ExecutionResult] = []
    context = clients.lease() if clients and not regression else httpx.AsyncClient(
        timeout=20.0,
        follow_redirects=not regression,
        verify=True if regression else settings.TARGET_VERIFY_SSL,
    )
    async with context as client:
        for test_row in test_rows:
            res = await execute_single_test(
                client=client,
                base_url=base_url,
                run_batch_id=run_batch_id,
                test_row=test_row,
            )
            if regression:
                # Persist provenance even when setup failed before the main request.
                res.request_sent = {
                    **(res.request_sent or {}),
                    "_regression": {"baseline_batch_id": baseline_batch_id, "target": base_url},
                }
            results.append(res)

    crud.bulk_create_run_logs(db, results)

    all_endpoints = crud.get_endpoints_by_spec(db, spec_id)
    tested_endpoint_ids = [t.endpoint_id for t in test_rows]
    if coverage is not None:
        ep_cov, method_cov = coverage.calculate_coverage(all_endpoints, tested_endpoint_ids)
    else:
        ep_cov, method_cov = (0.0, 0.0)

    total = len(results)
    passed = sum(1 for r in results if r.overall_status == "PASS")
    failed = sum(1 for r in results if r.overall_status == "FAIL")
    errors = sum(1 for r in results if r.overall_status == "ERROR")
    setup_errors = sum(1 for r in results if r.failure_category == "SETUP_ERROR")
    executable_rate = round(((total - setup_errors) / total) * 100.0, 1) if total else 0.0

    return RunExecuteResponse(
        run_batch_id=run_batch_id,
        summary=RunSummary(
            total=total,
            passed=passed,
            failed=failed,
            errors=errors,
            setup_errors=setup_errors,
            executable_test_rate_pct=executable_rate,
            endpoint_coverage_pct=ep_cov,
            method_coverage_pct=method_cov,
        ),
        results=results,
    )
