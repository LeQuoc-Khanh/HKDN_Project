import hashlib
import json
from typing import Any, Dict, List, Set, Tuple
import yaml

HTTP_METHODS = {"get", "post", "put", "patch", "delete"}

def load_openapi_content(content: str) -> Dict[str, Any]:
    try:
        data = json.loads(content)
    except json.JSONDecodeError:
        data = yaml.safe_load(content)
    if not isinstance(data, dict) or "paths" not in data:
        raise ValueError("Invalid OpenAPI document: missing 'paths'")
    return data

def resolve_refs(doc: Dict[str, Any], node: Any, seen: Set[str] | None = None, depth: int = 0) -> Any:
    if depth > 12 or not isinstance(node, (dict, list)):
        return node
    if isinstance(node, list):
        return [resolve_refs(doc, item, set(seen or ()), depth + 1) for item in node]

    if "$ref" in node and isinstance(node["$ref"], str):
        ref = node["$ref"]
        if ref in (seen or ()):
            return {"type": "object", "x-circular-ref": ref}
        parts = ref.lstrip("#/").split("/")
        cur: Any = doc
        for p in parts:
            cur = cur.get(p) if isinstance(cur, dict) else None
        if isinstance(cur, dict):
            next_seen = set(seen or ())
            next_seen.add(ref)
            merged = {**resolve_refs(doc, cur, next_seen, depth + 1), **{k: v for k, v in node.items() if k != "$ref"}}
            return merged

    out: Dict[str, Any] = {}
    for k, v in node.items():
        if k == "anyOf" and isinstance(v, list):
            non_null = [resolve_refs(doc, item, set(seen or ()), depth + 1) for item in v if not (isinstance(item, dict) and item.get("type") == "null")]
            nullable = any(isinstance(item, dict) and item.get("type") == "null" for item in v)
            if len(non_null) == 1 and isinstance(non_null[0], dict):
                out = {**non_null[0], "nullable": nullable}
                continue
        out[k] = resolve_refs(doc, v, set(seen or ()), depth + 1)
    return out

def compute_rule_hash(payload: Dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()

def parse_endpoints(doc: Dict[str, Any]) -> List[Dict[str, Any]]:
    paths = doc.get("paths", {})
    endpoints: List[Dict[str, Any]] = []
    idx = 1

    for path, path_item in paths.items():
        if not isinstance(path_item, dict):
            continue
        path_params = path_item.get("parameters", [])
        for method, op in path_item.items():
            m = method.lower()
            if m not in HTTP_METHODS or not isinstance(op, dict):
                continue

            resolved_op = resolve_refs(doc, op)
            params = []
            for p in [*path_params, *resolved_op.get("parameters", [])]:
                rp = resolve_refs(doc, p)
                if isinstance(rp, dict):
                    params.append({
                        "name": rp.get("name"),
                        "in": rp.get("in"),
                        "required": bool(rp.get("required", False)),
                        "schema": rp.get("schema", {}),
                    })

            req_body = resolved_op.get("requestBody", {})
            content = req_body.get("content", {}) if isinstance(req_body, dict) else {}
            body_schema = (
                (content.get("application/json") or content.get("application/*") or {}).get("schema")
                if isinstance(content, dict)
                else None
            )

            responses = resolved_op.get("responses", {})
            rule_payload = {
                "method": m.upper(),
                "path": path,
                "parameters": params,
                "request_body_schema": body_schema,
                "response_codes": sorted(list(responses.keys())) if isinstance(responses, dict) else [],
            }
            rule_hash = compute_rule_hash(rule_payload)

            required_fields = body_schema.get("required", []) if isinstance(body_schema, dict) else []
            endpoints.append({
                "endpoint_key": f"ep_{idx:02d}",
                "path": path,
                "method": m.upper(),
                "summary": resolved_op.get("summary") or resolved_op.get("operationId") or f"{m.upper()} {path}",
                "operation_id": resolved_op.get("operationId"),
                "tags": resolved_op.get("tags", []),
                "params": params,
                "rules": rule_payload,
                "required_fields": required_fields,
                "rule_hash": rule_hash,
            })
            idx += 1

    return endpoints
