import copy
import hashlib
import json
from typing import Any, Dict, List, Optional, Set, Tuple

import httpx
import yaml

from app.core.config import settings
from app.schemas.contracts import EndpointSpec, SwaggerImportRequest

HTTP_METHODS = ("get", "post", "put", "patch", "delete")


def load_raw_spec(payload: SwaggerImportRequest) -> Dict[str, Any]:
    """Load OpenAPI/Swagger JSON or YAML from URL or raw text."""
    raw_text = payload.content.strip()
    if payload.source_type == "url":
        try:
            resp = httpx.get(
                raw_text,
                timeout=20.0,
                follow_redirects=True,
                verify=settings.TARGET_VERIFY_SSL,
            )
            resp.raise_for_status()
            raw_text = resp.text
        except httpx.HTTPError as exc:
            raise ValueError(f"Không thể tải Swagger từ URL '{payload.content}': {exc}") from exc

    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError:
        try:
            parsed = yaml.safe_load(raw_text)
        except yaml.YAMLError as exc:
            raise ValueError(f"Nội dung Swagger không phải JSON/YAML hợp lệ: {exc}") from exc

    if not isinstance(parsed, dict) or "paths" not in parsed:
        raise ValueError("Swagger/OpenAPI spec thiếu trường 'paths' hợp lệ.")
    return parsed


def _resolve_pointer(ref: str, root: Dict[str, Any]) -> Any:
    if not ref.startswith("#/"):
        return {}
    parts = ref[2:].split("/")
    current: Any = root
    for part in parts:
        part = part.replace("~1", "/").replace("~0", "~")
        if isinstance(current, dict) and part in current:
            current = current[part]
        else:
            return {}
    return current


def resolve_refs(node: Any, root: Dict[str, Any], seen: Optional[Set[str]] = None) -> Any:
    """Recursively dereference local OpenAPI $ref pointers."""
    if seen is None:
        seen = set()

    if isinstance(node, list):
        return [resolve_refs(item, root, seen) for item in node]

    if not isinstance(node, dict):
        return node

    if "$ref" in node and isinstance(node["$ref"], str):
        ref = node["$ref"]
        if ref in seen:
            return {"type": "object"}
        target = _resolve_pointer(ref, root)
        merged = copy.deepcopy(target) if isinstance(target, dict) else {}
        for k, v in node.items():
            if k != "$ref":
                merged[k] = v
        return resolve_refs(merged, root, seen | {ref})

    return {k: resolve_refs(v, root, seen) for k, v in node.items()}


def _unwrap_nullable_schema(schema: Dict[str, Any]) -> Tuple[Dict[str, Any], bool]:
    """Handle OpenAPI 3.1 anyOf: [schema, {type: null}] and OpenAPI 3.0 nullable."""
    if not isinstance(schema, dict):
        return {}, False

    nullable = bool(schema.get("nullable", False))
    if "anyOf" in schema and isinstance(schema["anyOf"], list):
        non_null = [
            s for s in schema["anyOf"] if isinstance(s, dict) and s.get("type") != "null"
        ]
        has_null = any(isinstance(s, dict) and s.get("type") == "null" for s in schema["anyOf"])
        if len(non_null) == 1:
            merged = dict(non_null[0])
            for k, v in schema.items():
                if k != "anyOf" and k not in merged:
                    merged[k] = v
            return merged, nullable or has_null
    return schema, nullable


def _extract_field_rule(schema: Dict[str, Any], required: bool, location: str) -> Dict[str, Any]:
    unwrapped, nullable = _unwrap_nullable_schema(schema)
    rule: Dict[str, Any] = {
        "in": location,
        "required": required,
    }
    if nullable:
        rule["nullable"] = True
    for key in (
        "type",
        "format",
        "minLength",
        "maxLength",
        "minimum",
        "maximum",
        "exclusiveMinimum",
        "exclusiveMaximum",
        "pattern",
        "enum",
        "const",
        "default",
    ):
        if key in unwrapped:
            rule[key] = unwrapped[key]
    return rule


def _extract_examples(obj: Dict[str, Any]) -> List[Any]:
    examples: List[Any] = []
    if "example" in obj:
        examples.append(obj["example"])
    if isinstance(obj.get("examples"), dict):
        for ex_name, ex_val in obj["examples"].items():
            if isinstance(ex_val, dict) and "value" in ex_val:
                examples.append({"name": ex_name, "value": ex_val["value"]})
            else:
                examples.append({"name": ex_name, "value": ex_val})
    return examples


def _compute_rule_hash(
    method: str,
    path: str,
    params_schema: Dict[str, Any],
    body_schema: Dict[str, Any],
    field_rules: Dict[str, Any],
) -> str:
    canonical = {
        "method": method,
        "path": path,
        "params_schema": params_schema,
        "body_schema": body_schema,
        "rules": field_rules,
    }
    payload = json.dumps(canonical, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def parse_endpoints(raw_spec: Dict[str, Any]) -> List[EndpointSpec]:
    """Parse OpenAPI 3.0 / 3.1 spec into normalized EndpointSpec objects."""
    endpoints: List[EndpointSpec] = []
    paths = raw_spec.get("paths", {})
    if not isinstance(paths, dict):
        return endpoints

    idx = 0
    for path, path_item in paths.items():
        if not isinstance(path_item, dict):
            continue

        path_level_params = path_item.get("parameters", [])
        for method_lower in HTTP_METHODS:
            op = path_item.get(method_lower)
            if not isinstance(op, dict):
                continue

            idx += 1
            method = method_lower.upper()
            summary = op.get("summary") or op.get("operationId") or f"{method} {path}"
            description = op.get("description") or ""

            # 1. Parameters (merge path-level + operation-level)
            combined_params: Dict[Tuple[str, str], Dict[str, Any]] = {}
            for raw_p in list(path_level_params) + list(op.get("parameters", [])):
                p = resolve_refs(raw_p, raw_spec)
                if not isinstance(p, dict) or "name" not in p:
                    continue
                key = (p["name"], p.get("in", "query"))
                combined_params[key] = p

            params_schema: Dict[str, Any] = {}
            field_rules: Dict[str, Any] = {}
            required_fields: List[str] = []
            examples_meta: Dict[str, Any] = {"params": {}, "body": []}

            for (p_name, p_in), p_obj in combined_params.items():
                p_required = bool(p_obj.get("required", p_in == "path"))
                p_schema = resolve_refs(p_obj.get("schema", {"type": "string"}), raw_spec)
                unwrapped, nullable = _unwrap_nullable_schema(p_schema)
                params_schema[p_name] = {
                    "in": p_in,
                    "required": p_required,
                    "schema": p_schema,
                    "type": unwrapped.get("type", "string"),
                    **({"format": unwrapped["format"]} if "format" in unwrapped else {}),
                    **({"nullable": True} if nullable else {}),
                }
                field_rules[f"{p_in}.{p_name}"] = _extract_field_rule(p_schema, p_required, p_in)
                if p_required and p_name not in required_fields:
                    required_fields.append(p_name)

                p_examples = _extract_examples(p_obj)
                if p_examples:
                    examples_meta["params"][p_name] = p_examples

            # 2. Request Body
            body_schema: Dict[str, Any] = {}
            req_body = resolve_refs(op.get("requestBody"), raw_spec)
            if isinstance(req_body, dict):
                content = req_body.get("content", {})
                media_obj = content.get("application/json")
                if media_obj is None and isinstance(content, dict) and content:
                    media_obj = next(iter(content.values()))
                if isinstance(media_obj, dict):
                    raw_body_schema = media_obj.get("schema", {})
                    body_schema = resolve_refs(raw_body_schema, raw_spec)
                    body_required = list(body_schema.get("required", []))
                    for req_f in body_required:
                        if req_f not in required_fields:
                            required_fields.append(req_f)
                    for prop_name, prop_schema in (body_schema.get("properties") or {}).items():
                        field_rules[f"body.{prop_name}"] = _extract_field_rule(
                            prop_schema,
                            required=prop_name in body_required,
                            location="body",
                        )
                    examples_meta["body"] = _extract_examples(media_obj)

            # 3. Response Schemas (for Validator & Runner Tier 2)
            response_schemas: Dict[str, Any] = {}
            for status_code, raw_resp in (op.get("responses") or {}).items():
                resp_obj = resolve_refs(raw_resp, raw_spec)
                if not isinstance(resp_obj, dict):
                    continue
                resp_content = resp_obj.get("content", {})
                json_media = resp_content.get("application/json")
                if isinstance(json_media, dict) and "schema" in json_media:
                    response_schemas[str(status_code)] = resolve_refs(json_media["schema"], raw_spec)
                else:
                    response_schemas[str(status_code)] = {}

            rule_hash = _compute_rule_hash(method, path, params_schema, body_schema, field_rules)

            # Store metadata under underscore keys so DB schema stays untouched
            rules_payload: Dict[str, Any] = {
                **field_rules,
                "_operation_id": op.get("operationId", ""),
                "_tags": op.get("tags", []),
                "_description": description,
                "_examples": examples_meta,
                "_response_schemas": response_schemas,
            }

            endpoints.append(
                EndpointSpec(
                    endpoint_id=f"ep_{idx:02d}",
                    path=path,
                    method=method,  # type: ignore[arg-type]
                    summary=summary,
                    required_fields=required_fields,
                    params_schema=params_schema,
                    body_schema=body_schema,
                    rules=rules_payload,
                    rule_hash=rule_hash,
                )
            )

    return endpoints


def parse_swagger(payload: SwaggerImportRequest) -> Tuple[Dict[str, Any], List[EndpointSpec]]:
    raw_spec = load_raw_spec(payload)
    endpoints = parse_endpoints(raw_spec)
    return raw_spec, endpoints
