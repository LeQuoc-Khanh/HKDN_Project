from typing import Any, Callable, Dict, List, Optional

import httpx
from jsonschema import Draft202012Validator, FormatChecker

from app.schemas.contracts import (
    BusinessCheckSpec,
    BusinessStateTier,
    HttpStatusTier,
    ResponseSchemaTier,
)

_MISSING = object()


def evaluate_http_status(expected: int, actual: Optional[int]) -> HttpStatusTier:
    return HttpStatusTier(
        passed=(actual == expected),
        expected=expected,
        actual=actual,
    )


def evaluate_response_schema(
    actual_status: Optional[int],
    actual_body: Any,
    response_schemas: Dict[str, Any],
    schema_check: bool = True,
) -> ResponseSchemaTier:
    if not schema_check:
        return ResponseSchemaTier(passed=True, errors=[])

    if actual_status is None:
        return ResponseSchemaTier(
            passed=False,
            errors=["Không nhận được HTTP response để kiểm tra schema"],
        )

    schema = response_schemas.get(str(actual_status))
    if not schema:
        return ResponseSchemaTier(passed=True, errors=[])

    errors: List[str] = []
    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    for err in validator.iter_errors(actual_body):
        loc = ".".join(str(p) for p in err.absolute_path)
        prefix = f"{loc}: " if loc else ""
        errors.append(f"{prefix}{err.message}")

    return ResponseSchemaTier(passed=(len(errors) == 0), errors=errors)


def _lookup_field(data: Any, dotted_key: str) -> Any:
    current = data
    for part in dotted_key.split("."):
        if isinstance(current, dict) and part in current:
            current = current[part]
        elif isinstance(current, list) and part.isdigit() and int(part) < len(current):
            current = current[int(part)]
        else:
            return _MISSING
    return current


def evaluate_main_response_checks(
    actual_headers: Dict[str, str],
    actual_body: Any,
    expected_headers: Dict[str, str],
    expected_body_fields: Dict[str, Any],
    ctx: Dict[str, Any],
    render_fn: Callable[[Any, Dict[str, Any]], Any],
) -> List[str]:
    """Verify SRS main-response assertions such as Location header (201) and error.code (4xx)."""
    errors: List[str] = []
    lower_headers = {k.lower(): v for k, v in (actual_headers or {}).items()}

    for h_key, h_exp in (expected_headers or {}).items():
        rendered_exp = render_fn(h_exp, ctx)
        actual_val = lower_headers.get(h_key.lower())
        if actual_val is None or actual_val == "":
            errors.append(f"Thiếu header bắt buộc '{h_key}'")
        elif rendered_exp != "__not_null__" and actual_val != str(rendered_exp):
            errors.append(f"Header '{h_key}'={actual_val!r} != kỳ vọng {rendered_exp!r}")

    for field_key, f_exp in (expected_body_fields or {}).items():
        rendered_exp = render_fn(f_exp, ctx)
        actual_val = _lookup_field(actual_body, field_key)
        if actual_val is _MISSING:
            errors.append(f"Response thiếu trường '{field_key}'")
        elif rendered_exp == "__not_null__":
            if actual_val is None:
                errors.append(f"Response '{field_key}' là null (kỳ vọng khác null)")
        elif actual_val != rendered_exp:
            errors.append(f"Response '{field_key}'={actual_val!r} != kỳ vọng {rendered_exp!r}")

    return errors


async def evaluate_business_state(
    client: httpx.AsyncClient,
    base_url: str,
    business_check: Optional[BusinessCheckSpec],
    ctx: Dict[str, Any],
    render_fn: Callable[[Any, Dict[str, Any]], Any],
    skip_reason: Optional[str] = None,
    main_check_errors: Optional[List[str]] = None,
    has_main_checks: bool = False,
) -> BusinessStateTier:
    main_errs = main_check_errors or []

    if business_check is None:
        if main_errs:
            return BusinessStateTier(
                passed=False,
                detail=f"Lệch dữ liệu response chính: {'; '.join(main_errs)}",
            )
        if has_main_checks:
            return BusinessStateTier(
                passed=True,
                detail="Khớp toàn bộ expected_headers & expected_body_fields (SRS contract)",
            )
        return BusinessStateTier(
            passed=True,
            detail="Không yêu cầu bước đối chiếu Business State bổ sung",
        )

    if skip_reason:
        detail = skip_reason
        if main_errs:
            detail = f"{detail} | Lỗi response chính: {'; '.join(main_errs)}"
        return BusinessStateTier(passed=False, detail=detail)

    rendered_path = str(render_fn(business_check.path, ctx))
    if "{{" in rendered_path:
        return BusinessStateTier(
            passed=False,
            detail=f"Không thể chạy business_check vì thiếu biến động trong path: {rendered_path}",
        )

    url = f"{base_url.rstrip('/')}/{rendered_path.lstrip('/')}"
    try:
        resp = await client.request(business_check.method, url)
    except httpx.HTTPError as exc:
        return BusinessStateTier(
            passed=False,
            detail=f"Lỗi gọi {business_check.method} {rendered_path}: {exc}",
        )

    if resp.status_code != business_check.expected_status:
        return BusinessStateTier(
            passed=False,
            detail=(
                f"{business_check.method} {rendered_path} trả về {resp.status_code} "
                f"(kỳ vọng {business_check.expected_status})"
            ),
        )

    try:
        resp_json = resp.json()
    except ValueError:
        resp_json = None

    expected_fields = render_fn(business_check.expected_fields or {}, ctx)
    mismatches: List[str] = list(main_errs)
    if isinstance(expected_fields, dict):
        for key, expected_val in expected_fields.items():
            actual_val = _lookup_field(resp_json, key)
            if actual_val is _MISSING:
                mismatches.append(f"thiếu trường '{key}'")
            elif expected_val == "__not_null__":
                if actual_val is None:
                    mismatches.append(f"'{key}' là null (kỳ vọng khác null)")
            elif actual_val != expected_val:
                mismatches.append(
                    f"'{key}' thực tế={actual_val!r} != kỳ vọng={expected_val!r}"
                )

    if mismatches:
        return BusinessStateTier(
            passed=False,
            detail=f"{business_check.method} {rendered_path} lệch dữ liệu: {'; '.join(mismatches)}",
        )

    return BusinessStateTier(
        passed=True,
        detail=f"{business_check.method} {rendered_path} ({resp.status_code}) khớp toàn bộ dữ liệu nghiệp vụ",
    )
