from concurrent.futures import ThreadPoolExecutor
import json
import logging
import time
import uuid
from typing import Any, Dict, List, Literal, Optional

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from app.core.config import settings
from app.db.models import EndpointModel
from app.prompts.test_gen_prompt import (
    SYSTEM_INSTRUCTION,
    build_auto_heal_prompt,
    build_endpoint_generation_prompt,
)
from app.schemas.contracts import (
    AssertionsSpec,
    BusinessCheckSpec,
    DeclarativeTestSpec,
    PrerequisiteStep,
    RequestSpec,
    TeardownSpec,
)

try:
    from app.services import validator
except ImportError:
    validator = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)


# ==========================================
# GEMINI-SAFE STRUCTURED OUTPUT DTOs
# ==========================================
class PrerequisiteDTO(BaseModel):
    action: str = Field(..., description="e.g. 'POST /api/v1/customers'")
    headers_json: str = Field(default='{"Content-Type": "application/json"}')
    body_json: str = Field(default="null")
    extract_json: str = Field(default="{}")


class BusinessCheckDTO(BaseModel):
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"] = "GET"
    path: str
    expected_status: int = 200
    expected_fields_json: str = Field(default="{}")


class TeardownDTO(BaseModel):
    method: Literal["DELETE", "PUT", "PATCH", "POST"] = "POST"
    path: str
    headers_json: str = Field(default="{}")


class GeneratedTestCaseDTO(BaseModel):
    requirement_id: Optional[str] = Field(default=None, description="e.g. 'FR-08', 'D06'")
    field_path: str = Field(..., description="e.g. 'body.quantity' or 'path.productId'")
    test_type: Literal["positive", "negative", "boundary"]
    title: str
    prerequisites: List[PrerequisiteDTO] = Field(default_factory=list)
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
    path: str
    headers_json: str = Field(default='{"Content-Type": "application/json"}')
    query_json: str = Field(default="{}")
    body_json: str = Field(default="null")
    extract_vars_json: str = Field(default="{}")
    expected_status: int
    schema_check: bool = True
    expected_headers_json: str = Field(default="{}")
    expected_body_fields_json: str = Field(default="{}")
    business_check: Optional[BusinessCheckDTO] = None
    teardown: Optional[TeardownDTO] = None


class GeneratedTestBatchDTO(BaseModel):
    test_cases: List[GeneratedTestCaseDTO]


def _safe_json_loads(raw: str, default: Any) -> Any:
    if not raw or not isinstance(raw, str):
        return default
    text = raw.strip()
    if text == "" or text.lower() == "null":
        return default
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        return default


def _dto_to_declarative_spec(
    dto: GeneratedTestCaseDTO,
    endpoint: EndpointModel,
) -> DeclarativeTestSpec:
    prereqs: List[PrerequisiteStep] = []
    for step in dto.prerequisites:
        headers = _safe_json_loads(step.headers_json, {})
        body = _safe_json_loads(step.body_json, None)
        extract = _safe_json_loads(step.extract_json, {})
        prereqs.append(
            PrerequisiteStep(
                action=step.action,
                headers=headers if isinstance(headers, dict) else {},
                body=body if isinstance(body, dict) else None,
                extract=extract if isinstance(extract, dict) else {},
            )
        )

    req_headers = _safe_json_loads(dto.headers_json, {})
    req_query = _safe_json_loads(dto.query_json, {})
    req_body = _safe_json_loads(dto.body_json, None)
    extract_vars = _safe_json_loads(dto.extract_vars_json, {})
    exp_headers = _safe_json_loads(dto.expected_headers_json, {})
    exp_body_fields = _safe_json_loads(dto.expected_body_fields_json, {})

    business_check = None
    if dto.business_check:
        exp_fields = _safe_json_loads(dto.business_check.expected_fields_json, {})
        business_check = BusinessCheckSpec(
            method=dto.business_check.method,
            path=dto.business_check.path,
            expected_status=dto.business_check.expected_status,
            expected_fields=exp_fields if isinstance(exp_fields, dict) else {},
        )

    teardown = None
    if dto.teardown:
        td_headers = _safe_json_loads(dto.teardown.headers_json, {})
        teardown = TeardownSpec(
            method=dto.teardown.method,
            path=dto.teardown.path,
            headers=td_headers if isinstance(td_headers, dict) else {},
        )

    op_id = (endpoint.rules_json or {}).get("_operation_id") or f"{endpoint.method}_{endpoint.path}"
    field_path = dto.field_path or "request.*"
    stable_key = f"{op_id}::{dto.test_type}::{field_path}"

    return DeclarativeTestSpec(
        test_id=str(uuid.uuid4()),
        endpoint_id=endpoint.id,
        stable_key=stable_key,
        operation_id=op_id,
        requirement_id=dto.requirement_id,
        field_path=field_path,
        rule_hash=endpoint.rule_hash,
        test_type=dto.test_type,
        title=dto.title,
        prerequisites=prereqs,
        request=RequestSpec(
            method=dto.method,
            path=dto.path,
            headers=req_headers if isinstance(req_headers, dict) else {},
            query=req_query if isinstance(req_query, dict) else {},
            body=req_body,
        ),
        extract_vars=extract_vars if isinstance(extract_vars, dict) else {},
        assertions=AssertionsSpec(
            expected_status=dto.expected_status,
            schema_check=dto.schema_check,
            expected_headers=exp_headers if isinstance(exp_headers, dict) else {},
            expected_body_fields=exp_body_fields if isinstance(exp_body_fields, dict) else {},
            business_check=business_check,
        ),
        teardown=teardown,
        validation_status="Warning",
        validation_errors=[],
    )


def _endpoint_prompt_payload(endpoint: EndpointModel) -> Dict[str, Any]:
    rules = dict(endpoint.rules_json or {})
    response_codes = sorted((rules.get("_response_schemas") or {}).keys())
    return {
        "operation_id": rules.get("_operation_id", ""),
        "method": endpoint.method,
        "path": endpoint.path,
        "summary": endpoint.summary,
        "description": rules.get("_description", ""),
        "params_schema": endpoint.params_schema or {},
        "body_schema": endpoint.body_schema or {},
        "response_status_codes": response_codes,
    }


def _build_all_endpoints_summary(all_endpoints: List[EndpointModel]) -> List[Dict[str, Any]]:
    summary = []
    for ep in all_endpoints:
        rules = ep.rules_json or {}
        summary.append(
            {
                "operation_id": rules.get("_operation_id", ""),
                "method": ep.method,
                "path": ep.path,
                "summary": ep.summary,
                "body_schema": ep.body_schema or {},
                "response_codes": sorted((rules.get("_response_schemas") or {}).keys()),
            }
        )
    return summary


def _call_gemini_model(
    client: genai.Client, model_name: str, prompt: str
) -> List[GeneratedTestCaseDTO]:
    config_kwargs: Dict[str, Any] = {
        "system_instruction": SYSTEM_INSTRUCTION,
        "response_mime_type": "application/json",
        "response_schema": GeneratedTestBatchDTO,
        "temperature": 0.2,
    }
    try:
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                **config_kwargs,
                thinking_config=types.ThinkingConfig(thinking_budget=256),
            ),
        )
    except Exception as exc:
        if "thinking" in str(exc).lower() or "400" in str(exc):
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=types.GenerateContentConfig(**config_kwargs),
            )
        else:
            raise

    if response.parsed is not None:
        batch = GeneratedTestBatchDTO.model_validate(response.parsed)
        return batch.test_cases
    if response.text:
        batch = GeneratedTestBatchDTO.model_validate_json(response.text)
        return batch.test_cases
    return []


def _call_gemini_structured(prompt: str) -> List[GeneratedTestCaseDTO]:
    client = genai.Client(api_key=settings.GEMINI_API_KEY)
    candidates = list(
        dict.fromkeys(
            [
                settings.GEMINI_MODEL,
                "gemini-3.5-flash",
                "gemini-3.5-flash-lite",
                "gemini-3.1-flash-lite",
            ]
        )
    )
    last_exc: Optional[Exception] = None
    for model_name in candidates:
        for attempt in range(3):
            try:
                return _call_gemini_model(client, model_name, prompt)
            except Exception as exc:
                last_exc = exc
                msg = str(exc)
                if "404" in msg or "NOT_FOUND" in msg:
                    logger.info("Model %s not available, trying next candidate...", model_name)
                    break
                if "PerDay" in msg or "GenerateRequestsPerDay" in msg:
                    logger.info(
                        "Model %s daily quota exhausted, failing over to next model...",
                        model_name,
                    )
                    break
                if ("429" in msg or "RESOURCE_EXHAUSTED" in msg or "503" in msg) and attempt < 2:
                    wait_sec = 2.0 * (attempt + 1)
                    logger.info("Gemini transient/rate-limit error, retrying in %.1fs...", wait_sec)
                    time.sleep(wait_sec)
                    continue
                if "429" in msg or "RESOURCE_EXHAUSTED" in msg:
                    break
                raise
    if last_exc:
        raise last_exc
    return []


def _needs_auto_heal(spec: DeclarativeTestSpec) -> bool:
    if spec.validation_status == "Invalid Schema":
        return True
    if spec.validation_status == "Warning":
        return any(
            (
                "biến" in err.lower()
                or "chưa được trích xuất" in err.lower()
                or "chưa được khai báo" in err.lower()
            )
            for err in spec.validation_errors
        )
    return False


# ==========================================
# SELF-PROVISIONING RULE-BASED FALLBACK GENERATOR
# (Never hardcodes seeded customer/cart/order fixture UUIDs!)
# ==========================================
def _prereq_get_product() -> PrerequisiteStep:
    return PrerequisiteStep(
        action="GET /api/v1/products",
        headers={},
        body=None,
        extract={"product_id": "$.items[0].productId"},
    )


def _prereq_create_customer() -> PrerequisiteStep:
    return PrerequisiteStep(
        action="POST /api/v1/customers",
        headers={"Content-Type": "application/json"},
        body={"name": "Auto QA Customer", "email": "{{unique_email}}"},
        extract={"customer_id": "$.customerId"},
    )


def _prereq_create_cart() -> PrerequisiteStep:
    return PrerequisiteStep(
        action="POST /api/v1/carts",
        headers={"Content-Type": "application/json"},
        body={"customerId": "{{customer_id}}"},
        extract={"cart_id": "$.cartId"},
    )


def _prereq_set_cart_item(quantity: int = 2) -> PrerequisiteStep:
    return PrerequisiteStep(
        action="PUT /api/v1/carts/{{cart_id}}/items/{{product_id}}",
        headers={"Content-Type": "application/json"},
        body={"quantity": quantity},
        extract={},
    )


def _prereq_create_order() -> PrerequisiteStep:
    return PrerequisiteStep(
        action="POST /api/v1/orders",
        headers={"Content-Type": "application/json"},
        body={"cartId": "{{cart_id}}"},
        extract={"order_id": "$.orderId"},
    )


def _sample_value_from_schema(prop_name: str, schema: Dict[str, Any]) -> Any:
    if not isinstance(schema, dict):
        return "sample"
    if "const" in schema:
        return schema["const"]
    if "enum" in schema and schema["enum"]:
        return schema["enum"][0]
    t = schema.get("type", "string")
    fmt = schema.get("format", "")
    if t == "integer":
        return int(schema.get("minimum", 1))
    if t == "number":
        return float(schema.get("minimum", 1.0))
    if t == "boolean":
        return True
    if fmt == "email":
        return "{{unique_email}}"
    if fmt == "uuid":
        return "{{uuid}}"
    return f"Test {prop_name}"


def _rule_based_fallback_tests(endpoint: EndpointModel) -> List[DeclarativeTestSpec]:
    rules = endpoint.rules_json or {}
    op_id = rules.get("_operation_id") or f"{endpoint.method}_{endpoint.path}"
    response_codes = (rules.get("_response_schemas") or {}).keys()
    ok_status = 201 if "201" in response_codes else 200
    path = endpoint.path
    method = endpoint.method

    prereqs: List[PrerequisiteStep] = []
    pos_path = path
    pos_body: Any = None
    extract_vars: Dict[str, str] = {}
    teardown: Optional[TeardownSpec] = None
    exp_headers: Dict[str, str] = {"Location": "__not_null__"} if ok_status == 201 else {}

    # Build portable self-provisioning prerequisites for known resource patterns
    if "{productId}" in path and "carts" not in path:
        prereqs = [_prereq_get_product()]
        pos_path = path.replace("{productId}", "{{product_id}}")
    elif "{customerId}" in path:
        prereqs = [_prereq_create_customer()]
        pos_path = path.replace("{customerId}", "{{customer_id}}")
    elif path.endswith("/carts") and method == "POST":
        prereqs = [_prereq_create_customer()]
        pos_body = {"customerId": "{{customer_id}}"}
        extract_vars = {"cart_id": "$.cartId"}
    elif "{cartId}" in path and "{productId}" in path:
        prereqs = [_prereq_get_product(), _prereq_create_customer(), _prereq_create_cart()]
        pos_path = path.replace("{cartId}", "{{cart_id}}").replace("{productId}", "{{product_id}}")
        pos_body = {"quantity": 2}
    elif "{cartId}" in path:
        prereqs = [_prereq_create_customer(), _prereq_create_cart()]
        pos_path = path.replace("{cartId}", "{{cart_id}}")
    elif path.endswith("/orders") and method == "POST":
        prereqs = [
            _prereq_get_product(),
            _prereq_create_customer(),
            _prereq_create_cart(),
            _prereq_set_cart_item(2),
        ]
        pos_body = {"cartId": "{{cart_id}}"}
        extract_vars = {"order_id": "$.orderId"}
        teardown = TeardownSpec(method="POST", path="/api/v1/orders/{{order_id}}/cancel", headers={})
    elif "{orderId}" in path:
        prereqs = [
            _prereq_get_product(),
            _prereq_create_customer(),
            _prereq_create_cart(),
            _prereq_set_cart_item(2),
            _prereq_create_order(),
        ]
        pos_path = path.replace("{orderId}", "{{order_id}}")
        if not path.endswith("/cancel"):
            teardown = TeardownSpec(method="POST", path="/api/v1/orders/{{order_id}}/cancel", headers={})
    else:
        body_schema = endpoint.body_schema or {}
        if body_schema:
            pos_body = {
                k: _sample_value_from_schema(k, v)
                for k, v in (body_schema.get("properties") or {}).items()
            }

    tests: List[DeclarativeTestSpec] = [
        DeclarativeTestSpec(
            test_id=str(uuid.uuid4()),
            endpoint_id=endpoint.id,
            stable_key=f"{op_id}::positive::request.*",
            operation_id=op_id,
            field_path="request.*",
            rule_hash=endpoint.rule_hash,
            test_type="positive",
            title=f"Positive (Self-Provision): {method} {path} hợp lệ",
            prerequisites=prereqs,
            request=RequestSpec(
                method=method,  # type: ignore[arg-type]
                path=pos_path,
                headers={"Content-Type": "application/json"} if pos_body is not None else {},
                query={},
                body=pos_body,
            ),
            extract_vars=extract_vars,
            assertions=AssertionsSpec(
                expected_status=ok_status,
                schema_check=True,
                expected_headers=exp_headers,
            ),
            teardown=teardown,
            validation_status="Warning",
            validation_errors=[],
        )
    ]

    # Negative 422 test (malformed UUID or missing required body field)
    neg_path = pos_path
    neg_prereqs: List[PrerequisiteStep] = []
    neg_body = dict(pos_body) if isinstance(pos_body, dict) else None
    neg_query: Dict[str, Any] = {}
    neg_field = "request.*"

    if "{" in path:
        for p_name, p_meta in (endpoint.params_schema or {}).items():
            if isinstance(p_meta, dict) and p_meta.get("in") == "path":
                neg_path = path.replace("{" + p_name + "}", "not-a-valid-uuid")
                for other_p in (endpoint.params_schema or {}):
                    if other_p != p_name:
                        neg_path = neg_path.replace(
                            "{" + other_p + "}", "00000000-0000-4000-8000-000000009999"
                        )
                neg_field = f"path.{p_name}"
                break
    elif isinstance(neg_body, dict) and neg_body:
        first_key = next(iter(neg_body.keys()))
        neg_body.pop(first_key)
        neg_field = f"body.{first_key}"
    elif endpoint.params_schema:
        first_q = next(iter(endpoint.params_schema.keys()))
        neg_query = {first_q: ""}
        neg_field = f"query.{first_q}"

    tests.append(
        DeclarativeTestSpec(
            test_id=str(uuid.uuid4()),
            endpoint_id=endpoint.id,
            stable_key=f"{op_id}::negative::{neg_field}",
            operation_id=op_id,
            field_path=neg_field,
            rule_hash=endpoint.rule_hash,
            test_type="negative",
            title=f"Negative (Rule-based): {method} {path} dữ liệu không hợp lệ (422)",
            prerequisites=neg_prereqs,
            request=RequestSpec(
                method=method,  # type: ignore[arg-type]
                path=neg_path,
                headers={"Content-Type": "application/json"} if neg_body is not None else {},
                query=neg_query,
                body=neg_body,
            ),
            extract_vars={},
            assertions=AssertionsSpec(
                expected_status=422,
                schema_check=True,
                expected_body_fields={"error.code": "VALIDATION_ERROR"},
            ),
            teardown=None,
            validation_status="Warning",
            validation_errors=[],
        )
    )
    return tests


def _deduplicate_specs(specs: List[DeclarativeTestSpec]) -> List[DeclarativeTestSpec]:
    seen = set()
    unique: List[DeclarativeTestSpec] = []
    for spec in specs:
        sig = (
            spec.endpoint_id,
            spec.test_type,
            spec.request.method,
            spec.request.path,
            spec.assertions.expected_status,
            spec.title.strip().lower(),
        )
        if sig in seen:
            continue
        seen.add(sig)
        unique.append(spec)
    return unique


def _generate_for_single_endpoint(
    endpoint: EndpointModel,
    all_summary: List[Dict[str, Any]],
    use_gemini: bool,
) -> List[DeclarativeTestSpec]:
    ep_payload = _endpoint_prompt_payload(endpoint)
    generated_specs: List[DeclarativeTestSpec] = []

    if use_gemini:
        try:
            prompt = build_endpoint_generation_prompt(ep_payload, all_summary)
            dtos = _call_gemini_structured(prompt)
            generated_specs = [_dto_to_declarative_spec(d, endpoint) for d in dtos]
        except Exception as exc:
            logger.warning(
                "Gemini generation failed for %s %s: %s. Falling back to self-provisioning rule-based.",
                endpoint.method,
                endpoint.path,
                exc,
            )

    if not generated_specs:
        generated_specs = _rule_based_fallback_tests(endpoint)

    if validator is None:
        return _deduplicate_specs(generated_specs)

    clean_specs: List[DeclarativeTestSpec] = []
    broken_specs: List[DeclarativeTestSpec] = []
    for spec in generated_specs:
        status, errors = validator.validate_single_test_spec(spec, endpoint)
        spec.validation_status = status
        spec.validation_errors = errors
        if _needs_auto_heal(spec):
            broken_specs.append(spec)
        else:
            clean_specs.append(spec)

    if broken_specs and use_gemini:
        try:
            broken_payload = [
                {
                    "test_case": b.model_dump(mode="json"),
                    "validation_errors": b.validation_errors,
                }
                for b in broken_specs
            ]
            heal_prompt = build_auto_heal_prompt(ep_payload, broken_payload)
            healed_dtos = _call_gemini_structured(heal_prompt)
            healed_specs = [_dto_to_declarative_spec(d, endpoint) for d in healed_dtos]
            for h_spec in healed_specs:
                status, errors = validator.validate_single_test_spec(h_spec, endpoint)
                h_spec.validation_status = status
                h_spec.validation_errors = errors
                clean_specs.append(h_spec)
        except Exception as exc:
            logger.warning("Auto-heal failed for %s %s: %s", endpoint.method, endpoint.path, exc)
            clean_specs.extend(broken_specs)
    else:
        clean_specs.extend(broken_specs)

    return _deduplicate_specs(clean_specs)


def generate_tests_for_endpoints(
    target_endpoints: List[EndpointModel],
    all_spec_endpoints: List[EndpointModel],
) -> List[DeclarativeTestSpec]:
    """
    Hybrid AI Generator + Static Validation Gate + Auto-Heal loop.
    Runs endpoints concurrently (up to 4 workers) with compact thinking budget for fast turnaround.
    """
    all_summary = _build_all_endpoints_summary(all_spec_endpoints)
    use_gemini = bool(settings.GEMINI_API_KEY and "your_gemini" not in settings.GEMINI_API_KEY)

    if len(target_endpoints) <= 1 or not use_gemini:
        final_specs: List[DeclarativeTestSpec] = []
        for ep in target_endpoints:
            final_specs.extend(_generate_for_single_endpoint(ep, all_summary, use_gemini))
        return final_specs

    workers = min(4, len(target_endpoints))
    final_specs = []
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [
            pool.submit(_generate_for_single_endpoint, ep, all_summary, use_gemini)
            for ep in target_endpoints
        ]
        for fut in futures:
            final_specs.extend(fut.result())

    return final_specs
