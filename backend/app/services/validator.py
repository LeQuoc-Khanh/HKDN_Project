import re
import uuid
from typing import Any, Dict, List, Set, Tuple

from jsonschema import Draft202012Validator, FormatChecker

from app.db.models import EndpointModel
from app.schemas.contracts import DeclarativeTestSpec, ValidationStatus

TEMPLATE_VAR_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}")
BUILTIN_VARS = {"timestamp", "uuid", "unique_email"}


def _dummy_value_for_schema(schema: Dict[str, Any]) -> Any:
    """Create a schema-valid placeholder value for {{var}} during static JSON Schema validation."""
    if not isinstance(schema, dict):
        return "placeholder"

    if "anyOf" in schema and isinstance(schema["anyOf"], list):
        for sub in schema["anyOf"]:
            if isinstance(sub, dict) and sub.get("type") != "null":
                return _dummy_value_for_schema(sub)

    if "const" in schema:
        return schema["const"]
    if "enum" in schema and schema["enum"]:
        return schema["enum"][0]

    schema_type = schema.get("type", "string")
    fmt = schema.get("format", "")
    if schema_type == "integer":
        if "minimum" in schema:
            return int(schema["minimum"])
        if "exclusiveMinimum" in schema:
            return int(schema["exclusiveMinimum"]) + 1
        return 1
    if schema_type == "number":
        if "minimum" in schema:
            return float(schema["minimum"])
        if "exclusiveMinimum" in schema:
            return float(schema["exclusiveMinimum"]) + 1.0
        return 1.0
    if schema_type == "boolean":
        return True
    if schema_type == "array":
        return []
    if schema_type == "object":
        return {}

    if fmt == "uuid":
        return "00000000-0000-4000-8000-000000000001"
    if fmt == "email":
        return "valid.placeholder@example.com"
    if fmt == "date-time":
        return "2026-01-01T00:00:00Z"
    if fmt == "date":
        return "2026-01-01"
    return "valid_placeholder"


def _substitute_templates_for_validation(value: Any, schema: Dict[str, Any]) -> Any:
    """Replace {{var}} templates with schema-compatible values so static validation doesn't false-fail."""
    if isinstance(value, str) and TEMPLATE_VAR_RE.search(value):
        # If the string is an email template like "user_{{timestamp}}@example.com", replace only the tag
        if schema.get("format") == "email" and "@" in value:
            return TEMPLATE_VAR_RE.sub("123456", value)
        return _dummy_value_for_schema(schema)

    if isinstance(value, dict) and isinstance(schema, dict):
        props = schema.get("properties", {})
        return {
            k: _substitute_templates_for_validation(v, props.get(k, {}))
            for k, v in value.items()
        }

    if isinstance(value, list) and isinstance(schema, dict):
        item_schema = schema.get("items", {})
        return [_substitute_templates_for_validation(item, item_schema) for item in value]

    return value


def _collect_template_vars(obj: Any) -> Set[str]:
    found: Set[str] = set()
    if isinstance(obj, str):
        found.update(TEMPLATE_VAR_RE.findall(obj))
    elif isinstance(obj, dict):
        for k, v in obj.items():
            found.update(_collect_template_vars(k))
            found.update(_collect_template_vars(v))
    elif isinstance(obj, list):
        for item in obj:
            found.update(_collect_template_vars(item))
    return found


def _match_path_and_extract_params(template_path: str, actual_path: str) -> Tuple[bool, Dict[str, str]]:
    """Match '/api/v1/products/{productId}' against '/api/v1/products/{{product_id}}' or concrete values."""
    param_names = re.findall(r"\{([^}]+)\}", template_path)
    escaped = re.escape(template_path)
    for name in param_names:
        escaped = escaped.replace(re.escape("{" + name + "}"), f"(?P<{name}>[^/]+)")
    pattern = f"^{escaped}$"
    clean_actual = actual_path.split("?", 1)[0]
    m = re.match(pattern, clean_actual)
    if not m:
        return False, {}
    return True, m.groupdict()


def _validate_param_value(name: str, value: Any, param_meta: Dict[str, Any]) -> List[str]:
    errors: List[str] = []
    if isinstance(value, str) and TEMPLATE_VAR_RE.search(value):
        return errors

    schema = param_meta.get("schema") or {"type": param_meta.get("type", "string")}
    fmt = param_meta.get("format") or schema.get("format")
    if fmt == "uuid" and isinstance(value, str):
        try:
            uuid.UUID(value)
        except ValueError:
            errors.append(f"Tham số '{name}' có giá trị '{value}' không đúng định dạng UUID")
            return errors

    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    for err in validator.iter_errors(value):
        errors.append(f"Tham số '{name}' sai schema: {err.message}")
    return errors


def validate_single_test_spec(
    test_spec: DeclarativeTestSpec,
    endpoint: EndpointModel,
) -> Tuple[ValidationStatus, List[str]]:
    """
    Static Validation Gate: cross-check DeclarativeTestSpec against Swagger EndpointModel.
    Returns (status, messages) where status in {'Valid', 'Warning', 'Invalid Schema'}.
    """
    hard_errors: List[str] = []
    warnings: List[str] = []

    # 1. Method check
    if test_spec.request.method != endpoint.method:
        hard_errors.append(
            f"HTTP method '{test_spec.request.method}' không khớp Swagger ('{endpoint.method}')"
        )

    # 2. Path template check
    path_ok, extracted_path_params = _match_path_and_extract_params(
        endpoint.path, test_spec.request.path
    )
    if not path_ok:
        hard_errors.append(
            f"Path '{test_spec.request.path}' không khớp template '{endpoint.path}' trong Swagger"
        )

    # 3. Validate path & query parameters
    params_schema: Dict[str, Any] = endpoint.params_schema or {}
    param_violations: List[str] = []
    for p_name, p_meta in params_schema.items():
        if not isinstance(p_meta, dict):
            continue
        p_in = p_meta.get("in")
        p_req = bool(p_meta.get("required", False))
        if p_in == "path" and path_ok:
            val = extracted_path_params.get(p_name)
            if val is None and p_req:
                param_violations.append(f"Thiếu path parameter bắt buộc '{p_name}'")
            elif val is not None:
                param_violations.extend(_validate_param_value(p_name, val, p_meta))
        elif p_in == "query":
            if p_name in (test_spec.request.query or {}):
                val = test_spec.request.query[p_name]
                param_violations.extend(_validate_param_value(p_name, val, p_meta))
            elif p_req:
                param_violations.append(f"Thiếu query parameter bắt buộc '{p_name}'")

    # 4. Validate request body via jsonschema Draft 2020-12 + FormatChecker
    body_schema: Dict[str, Any] = endpoint.body_schema or {}
    body_violations: List[str] = []
    if body_schema:
        if test_spec.request.body is None:
            body_violations.append("Thiếu request body theo yêu cầu của Swagger")
        else:
            sanitized_body = _substitute_templates_for_validation(
                test_spec.request.body, body_schema
            )
            js_validator = Draft202012Validator(body_schema, format_checker=FormatChecker())
            for err in js_validator.iter_errors(sanitized_body):
                path_str = ".".join(str(p) for p in err.absolute_path)
                prefix = f"body.{path_str}: " if path_str else "body: "
                body_violations.append(f"{prefix}{err.message}")

    all_input_violations = param_violations + body_violations
    expected_status = test_spec.assertions.expected_status

    # Interpret input violations according to test_type
    if test_spec.test_type == "positive":
        if all_input_violations:
            hard_errors.extend(all_input_violations)
        if expected_status >= 400:
            warnings.append(
                f"Test loại 'positive' nhưng expected_status = {expected_status} (>= 400)"
            )
    elif test_spec.test_type == "boundary":
        if expected_status < 400 and all_input_violations:
            hard_errors.extend(all_input_violations)
        elif expected_status == 422 and not all_input_violations:
            warnings.append(
                "Test boundary kỳ vọng 422 nhưng payload/params hiện thỏa mãn toàn bộ ràng buộc schema"
            )
    elif test_spec.test_type == "negative":
        if expected_status < 400:
            warnings.append(
                f"Test loại 'negative' nhưng expected_status = {expected_status} (< 400)"
            )
        elif expected_status == 422 and not all_input_violations:
            warnings.append(
                "Test negative kỳ vọng 422 nhưng payload/params không vi phạm schema Swagger"
            )

    # 5. Expected status documented in Swagger responses?
    response_schemas = (endpoint.rules_json or {}).get("_response_schemas", {})
    if response_schemas and str(expected_status) not in response_schemas:
        warnings.append(
            f"expected_status {expected_status} không nằm trong danh sách responses của Swagger ({', '.join(sorted(response_schemas.keys()))})"
        )

    # 6. Maintainability: rule_hash sync check
    if test_spec.rule_hash != endpoint.rule_hash:
        warnings.append(
            "rule_hash của test case lệch với phiên bản Swagger hiện tại (cần review lại test)"
        )

    # 7. Dynamic variable template resolution check
    defined_vars: Set[str] = set(BUILTIN_VARS)
    for step_idx, step in enumerate(test_spec.prerequisites):
        step_used = _collect_template_vars(
            {"action": step.action, "headers": step.headers, "body": step.body}
        )
        missing_in_step = step_used - defined_vars
        if missing_in_step:
            warnings.append(
                f"Prerequisite #{step_idx + 1} dùng biến chưa được khai báo trước đó: {', '.join(sorted(missing_in_step))}"
            )
        defined_vars.update((step.extract or {}).keys())

    req_used = _collect_template_vars(
        {
            "path": test_spec.request.path,
            "headers": test_spec.request.headers,
            "query": test_spec.request.query,
            "body": test_spec.request.body,
        }
    )
    missing_in_req = req_used - defined_vars
    if missing_in_req:
        warnings.append(
            f"Request chính dùng biến động chưa được trích xuất: {', '.join(sorted(missing_in_req))}"
        )

    post_vars = defined_vars | set((test_spec.extract_vars or {}).keys())
    if test_spec.assertions.business_check:
        bc_used = _collect_template_vars(test_spec.assertions.business_check.model_dump())
        missing_bc = bc_used - post_vars
        if missing_bc:
            warnings.append(
                f"business_check dùng biến chưa được trích xuất: {', '.join(sorted(missing_bc))}"
            )
    if test_spec.teardown:
        td_used = _collect_template_vars(test_spec.teardown.model_dump())
        missing_td = td_used - post_vars
        if missing_td:
            warnings.append(
                f"teardown dùng biến chưa được trích xuất: {', '.join(sorted(missing_td))}"
            )

    if hard_errors:
        return "Invalid Schema", hard_errors + warnings
    if warnings:
        return "Warning", warnings
    return "Valid", []
