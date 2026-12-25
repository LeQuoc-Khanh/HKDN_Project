import json
import logging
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
# (Uses JSON-encoded strings for arbitrary dict fields to avoid Gemini's
#  non-empty OBJECT property restriction.)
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

    return DeclarativeTestSpec(
        test_id=str(uuid.uuid4()),
        endpoint_id=endpoint.id,
        field_path=dto.field_path or "request.*",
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
        "method": endpoint.method,
        "path": endpoint.path,
        "summary": endpoint.summary,
        "description": rules.get("_description", ""),
        "examples": rules.get("_examples", {}),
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
                "method": ep.method,
                "path": ep.path,
                "summary": ep.summary,
                "description": rules.get("_description", ""),
                "examples": rules.get("_examples", {}),
                "response_codes": sorted((rules.get("_response_schemas") or {}).keys()),
            }
        )
    return summary


def _call_gemini_model(
    client: genai.Client, model_name: str, prompt: str
) -> List[GeneratedTestCaseDTO]:
    response = client.models.generate_content(
        model=model_name,
        contents=prompt,
        config=types.GenerateContentConfig(
            system_instruction=SYSTEM_INSTRUCTION,
            response_mime_type="application/json",
            response_schema=GeneratedTestBatchDTO,
            temperature=0.2,
        ),
    )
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
        dict.fromkeys([settings.GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-2.5-flash"])
    )
    last_exc: Optional[Exception] = None
    for model_name in candidates:
        try:
            return _call_gemini_model(client, model_name, prompt)
        except Exception as exc:
            last_exc = exc
            if "404" in str(exc) or "NOT_FOUND" in str(exc):
                logger.info("Model %s not available, trying next candidate...", model_name)
                continue
            raise
    if last_exc:
        raise last_exc
    return []


# ==========================================
# DETERMINISTIC RULE-BASED FALLBACK GENERATOR
# (Guarantees zero downtime if Gemini key is absent or rate-limited)
# ==========================================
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
        return "00000000-0000-4000-8000-000000000101"
    return f"Test {prop_name}"


def _rule_based_fallback_tests(endpoint: EndpointModel) -> List[DeclarativeTestSpec]:
    rules = endpoint.rules_json or {}
    examples = rules.get("_examples", {})
    param_examples = examples.get("params", {})
    body_examples = examples.get("body", [])
    response_codes = (rules.get("_response_schemas") or {}).keys()
    ok_status = 201 if "201" in response_codes else 200

    # Resolve path with example value or UUID fallback
    concrete_path = endpoint.path
    for p_name, p_meta in (endpoint.params_schema or {}).items():
        if isinstance(p_meta, dict) and p_meta.get("in") == "path":
            ex_list = param_examples.get(p_name, [])
            ex_val = ex_list[0]["value"] if ex_list and isinstance(ex_list[0], dict) else "00000000-0000-4000-8000-000000000101"
            concrete_path = concrete_path.replace("{" + p_name + "}", str(ex_val))

    # Build positive body
    body_schema = endpoint.body_schema or {}
    pos_body = None
    if body_schema:
        if body_examples and isinstance(body_examples[0], dict) and isinstance(body_examples[0].get("value"), dict):
            pos_body = dict(body_examples[0]["value"])
            if "email" in pos_body:
                pos_body["email"] = "{{unique_email}}"
        else:
            pos_body = {
                k: _sample_value_from_schema(k, v)
                for k, v in (body_schema.get("properties") or {}).items()
            }

    tests: List[DeclarativeTestSpec] = [
        DeclarativeTestSpec(
            test_id=str(uuid.uuid4()),
            endpoint_id=endpoint.id,
            field_path="request.*",
            rule_hash=endpoint.rule_hash,
            test_type="positive",
            title=f"Positive (Rule-based): {endpoint.method} {endpoint.path} hợp lệ",
            prerequisites=[],
            request=RequestSpec(
                method=endpoint.method,  # type: ignore[arg-type]
                path=concrete_path,
                headers={"Content-Type": "application/json"} if pos_body is not None else {},
                query={},
                body=pos_body,
            ),
            extract_vars={},
            assertions=AssertionsSpec(expected_status=ok_status, schema_check=True),
            teardown=None,
            validation_status="Warning",
            validation_errors=[],
        )
    ]

    # Negative test
    neg_path = concrete_path
    neg_body = dict(pos_body) if isinstance(pos_body, dict) else pos_body
    neg_field = "request.*"
    if isinstance(neg_body, dict) and neg_body:
        first_key = next(iter(neg_body.keys()))
        neg_body.pop(first_key)
        neg_field = f"body.{first_key}"
    elif "{" in endpoint.path:
        for p_name, p_meta in (endpoint.params_schema or {}).items():
            if isinstance(p_meta, dict) and p_meta.get("in") == "path":
                neg_path = endpoint.path.replace("{" + p_name + "}", "not-a-valid-uuid")
                neg_field = f"path.{p_name}"
                break

    tests.append(
        DeclarativeTestSpec(
            test_id=str(uuid.uuid4()),
            endpoint_id=endpoint.id,
            field_path=neg_field,
            rule_hash=endpoint.rule_hash,
            test_type="negative",
            title=f"Negative (Rule-based): {endpoint.method} {endpoint.path} dữ liệu không hợp lệ (422)",
            prerequisites=[],
            request=RequestSpec(
                method=endpoint.method,  # type: ignore[arg-type]
                path=neg_path,
                headers={"Content-Type": "application/json"} if neg_body is not None else {},
                query={},
                body=neg_body,
            ),
            extract_vars={},
            assertions=AssertionsSpec(expected_status=422, schema_check=True),
            teardown=None,
            validation_status="Warning",
            validation_errors=[],
        )
    )
    return tests


def generate_tests_for_endpoints(
    target_endpoints: List[EndpointModel],
    all_spec_endpoints: List[EndpointModel],
) -> List[DeclarativeTestSpec]:
    """
    Hybrid AI Generator + Static Validation Gate + Auto-Heal loop.
    1. Calls Gemini Structured Outputs with full spec dependency context.
    2. Validates every generated test via validator.validate_single_test_spec.
    3. Auto-heals any 'Invalid Schema' tests with 1 targeted Gemini retry.
    4. Falls back to deterministic rule-based generation if Gemini fails.
    """
    all_summary = _build_all_endpoints_summary(all_spec_endpoints)
    final_specs: List[DeclarativeTestSpec] = []

    use_gemini = bool(settings.GEMINI_API_KEY and "your_gemini" not in settings.GEMINI_API_KEY)

    for endpoint in target_endpoints:
        ep_payload = _endpoint_prompt_payload(endpoint)
        generated_specs: List[DeclarativeTestSpec] = []

        if use_gemini:
            try:
                prompt = build_endpoint_generation_prompt(ep_payload, all_summary)
                dtos = _call_gemini_structured(prompt)
                generated_specs = [_dto_to_declarative_spec(d, endpoint) for d in dtos]
            except Exception as exc:
                logger.warning(
                    "Gemini generation failed for %s %s: %s. Falling back to rule-based.",
                    endpoint.method,
                    endpoint.path,
                    exc,
                )

        if not generated_specs:
            generated_specs = _rule_based_fallback_tests(endpoint)

        # Pass 1: Static Validation Gate (if TV 2 validator is available)
        if validator is None:
            final_specs.extend(generated_specs)
            continue

        valid_or_warn: List[DeclarativeTestSpec] = []
        broken_specs: List[DeclarativeTestSpec] = []
        for spec in generated_specs:
            status, errors = validator.validate_single_test_spec(spec, endpoint)
            spec.validation_status = status
            spec.validation_errors = errors
            if status == "Invalid Schema":
                broken_specs.append(spec)
            else:
                valid_or_warn.append(spec)

        # Pass 2: Auto-Heal any Invalid Schema test cases via Gemini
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
                    valid_or_warn.append(h_spec)
            except Exception as exc:
                logger.warning("Auto-heal failed for %s %s: %s", endpoint.method, endpoint.path, exc)
                valid_or_warn.extend(broken_specs)
        else:
            valid_or_warn.extend(broken_specs)

        final_specs.extend(valid_or_warn)

    return final_specs
