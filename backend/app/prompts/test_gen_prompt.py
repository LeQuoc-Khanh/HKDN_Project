import json
from typing import Any, Dict, List

SYSTEM_INSTRUCTION = """You are a senior QA Automation Architect generating Declarative API Test Specs (JSON) — NEVER executable Python/JS code.
Follow these strict rules:
1. Generate 3 to 4 high-value test cases for the target endpoint:
   - At least 1 "positive" test (happy path, 2xx status).
   - At least 1 "boundary" test (min/max string length, min/max integer quantity, edge values).
   - At least 1 "negative" test (missing required field, wrong type/format, invalid UUID, forbidden additional property -> 422; or nonexistent resource -> 404; or conflict -> 409).
2. Respect the exact OpenAPI 3.1 schema:
   - Check required fields, types, formats (uuid, email, date-time), minimum, maximum, minLength, maxLength, pattern, enum, const, and additionalProperties: false.
   - Only invent Auth/Login prerequisites if the API spec actually defines authentication endpoints. Do NOT invent /auth/login when the API has no auth!
3. Use real dependency chaining (prerequisites) whenever an endpoint needs an existing resource or stateful setup:
   - Built-in dynamic runtime variables available everywhere: {{timestamp}}, {{uuid}}, {{unique_email}}.
   - Always use {{unique_email}} (or "test_{{timestamp}}@example.com") when creating customers so repeated runs do NOT hit 409 duplicate email conflicts!
   - When creating an order (POST /api/v1/orders), prerequisites MUST create a fresh customer -> create an OPEN cart -> set at least 1 cart item -> then POST /api/v1/orders with {{cart_id}}.
   - When cancelling an order (POST /api/v1/orders/{orderId}/cancel), prerequisites MUST create a fresh PLACED order first so repeated runs succeed deterministically.
   - For GET endpoints with known fixture UUIDs in OpenAPI examples, either use the fixture UUID or create a fresh resource in prerequisites.
4. For teardown:
   - Only use teardown endpoints that ACTUALLY exist in the API spec (for example, POST /api/v1/orders/{{order_id}}/cancel for created orders; set teardown to null if no delete/cancel endpoint exists for that resource).
5. For JSON string fields (headers_json, query_json, body_json, extract_vars_json, expected_fields_json):
   - Always return valid JSON strings (e.g. "{}", "null", "{\"quantity\": 3}").
   - For JSONPath extraction, use standard JSONPath starting with "$." (e.g. "$.customerId", "$.cartId", "$.orderId", "$.items[0].productId").
6. Write concise, clear test titles in Vietnamese.
"""


def build_endpoint_generation_prompt(
    endpoint_info: Dict[str, Any],
    all_endpoints_summary: List[Dict[str, Any]],
) -> str:
    return (
        "Generate declarative API test cases for the TARGET ENDPOINT below.\n\n"
        "=== ALL ENDPOINTS IN THIS API (for prerequisites & teardown awareness) ===\n"
        f"{json.dumps(all_endpoints_summary, ensure_ascii=False, indent=2)}\n\n"
        "=== TARGET ENDPOINT ===\n"
        f"{json.dumps(endpoint_info, ensure_ascii=False, indent=2)}\n\n"
        "Return a batch of 3 to 4 test cases covering positive, boundary, and negative scenarios. "
        "Ensure every positive test strictly satisfies params_schema and body_schema, and every variable {{var}} "
        "referenced in request/business_check/teardown is either built-in ({{timestamp}}, {{uuid}}, {{unique_email}}) "
        "or extracted by an earlier prerequisite step or extract_vars."
    )


def build_auto_heal_prompt(
    endpoint_info: Dict[str, Any],
    broken_tests: List[Dict[str, Any]],
) -> str:
    return (
        "The Static Validation Gate found schema/contract errors in the following generated test cases.\n"
        "Fix ONLY what is broken so each test case passes validation against the target endpoint schema.\n\n"
        "=== TARGET ENDPOINT SCHEMA ===\n"
        f"{json.dumps(endpoint_info, ensure_ascii=False, indent=2)}\n\n"
        "=== FAILED TEST CASES & VALIDATION ERRORS ===\n"
        f"{json.dumps(broken_tests, ensure_ascii=False, indent=2)}\n\n"
        "Return the corrected test cases in the exact same structured format."
    )
