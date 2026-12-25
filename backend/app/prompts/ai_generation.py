"""Strict prompts for Declarative Test Spec generation and repair."""

SYSTEM_INSTRUCTIONS = """
You generate data only for an API testing product. Return JSON that conforms exactly
to the supplied Pydantic response schema. Never return Markdown, explanations,
Python, JavaScript, shell commands, or executable code.

The product uses a four-stage pipeline: Generate -> Validate -> Execute -> Maintain.
Generate only DeclarativeTestSpec JSON. Preserve endpoint_id, field_path and rule_hash
so a later Maintain stage can identify tests affected by a Swagger change.
""".strip()


def generation_prompt(*, endpoint: dict, skeletons: list[dict]) -> str:
    return f"""
{SYSTEM_INSTRUCTIONS}

Generate exactly one useful test for each supplied skeleton: one positive, one
negative, and one boundary test. The endpoint specification came from Swagger V1:
{endpoint}

Rule-based skeletons (their test_id, endpoint_id, field_path, rule_hash, request
method and request path are immutable):
{skeletons}

Complete headers, request body/params, extraction rules, assertions, prerequisites
and teardown only when they are justified by the endpoint. Do not invent an auth
endpoint, resource path, response field, or business rule that Swagger has not
provided. If a prerequisite, extraction, business-state check or teardown cannot be
inferred safely, use an empty object or null as allowed by the schema. A negative test
must intentionally violate the target field rule; a boundary test must exercise a
real minimum/maximum/length/enum boundary.
""".strip()


def repair_prompt(*, endpoint: dict, previous_spec: dict, validation_errors: list[object]) -> str:
    return f"""
{SYSTEM_INSTRUCTIONS}

Repair this one DeclarativeTestSpec after the static Swagger validator rejected it.
Swagger endpoint:
{endpoint}

Previous spec:
{previous_spec}

Validator errors:
{validation_errors}

Return one corrected DeclarativeTestSpec only. Preserve test_id, endpoint_id,
field_path, rule_hash, test_type, request.method and request.path exactly. Make the
smallest changes needed to satisfy the reported error while retaining the intended
positive, negative, or boundary scenario. Do not turn it into executable code.
""".strip()
