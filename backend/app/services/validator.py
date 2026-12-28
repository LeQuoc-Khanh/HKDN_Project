import re
from typing import Any, Dict, List, Tuple
from jsonschema import Draft202012Validator

VAR_PATTERN = re.compile(r"\{\{([a-zA-Z0-9_.-]+)\}\}")
ALLOWED_VARS = {"unique_email", "timestamp", "uuid", "order_id", "product_id", "customer_id", "cart_id"}
ALLOWED_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE"}

def validate_test_spec(spec: Dict[str, Any], expected_rule_hash: str | None = None, body_schema: Dict[str, Any] | None = None) -> Tuple[str, List[Dict[str, Any]]]:
    errors: List[Dict[str, Any]] = []

    req = spec.get("request") or {}
    method = str(req.get("method", "")).upper()
    path = str(req.get("path", ""))
    if method not in ALLOWED_METHODS:
        errors.append({"code": "INVALID_METHOD", "field_path": "request.method", "message": f"Unsupported method: {method}", "severity": "error"})
    if not path.startswith("/"):
        errors.append({"code": "INVALID_PATH", "field_path": "request.path", "message": "Path must start with '/'", "severity": "error"})

    assertions = spec.get("assertions") or {}
    status = assertions.get("expected_status")
    if not isinstance(status, int) or not (100 <= status <= 599):
        errors.append({"code": "INVALID_STATUS", "field_path": "assertions.expected_status", "message": "expected_status must be an HTTP status code", "severity": "error"})

    spec_hash = spec.get("rule_hash")
    if expected_rule_hash and spec_hash and spec_hash != expected_rule_hash:
        errors.append({"code": "RULE_HASH_DRIFT", "field_path": "rule_hash", "message": "rule_hash does not match latest OpenAPI spec", "severity": "warning"})

    # Kiểm tra biến động {{...}}
    serialized = str(spec)
    for var in set(VAR_PATTERN.findall(serialized)):
        if var not in ALLOWED_VARS:
            errors.append({"code": "UNDECLARED_VAR", "field_path": "request", "message": f"Undeclared template var: {{{{{var}}}}}", "severity": "warning"})

    # Kiểm tra body theo JSON Schema Draft 2020-12 nếu có
    if isinstance(body_schema, dict) and req.get("body") is not None:
        validator = Draft202012Validator(body_schema)
        for err in validator.iter_errors(req.get("body")):
            errors.append({
                "code": "SCHEMA_MISMATCH",
                "field_path": "request.body." + ".".join(str(p) for p in err.path),
                "message": err.message,
                "severity": "error",
            })

    has_error = any(e.get("severity") == "error" for e in errors)
    has_warning = any(e.get("severity") == "warning" for e in errors)
    if has_error:
        return "Invalid Schema", errors
    if has_warning:
        return "Warning", errors
    return "Valid", errors
