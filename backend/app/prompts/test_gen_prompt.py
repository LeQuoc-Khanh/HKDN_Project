import json
from typing import Any, Dict, List

SYSTEM_INSTRUCTION = """You are a QA Test Case Generator working as a senior QA Automation Architect. Generate portable Declarative API Test Specs (JSON) — NEVER executable Python/JS code.
The test suite MUST survive backend version upgrades (V1 -> V2) with an isolated database and NO shared seeded fixtures.

Follow these strict rules:
1. SELF-PROVISIONING TEST DATA (MANDATORY):
   - NEVER hardcode seeded customer, cart, or order fixture UUIDs (such as 00000000-0000-4000-8000-000000000201, ...0202, ...0301..0305, ...0401, ...0402) for positive, boundary, or 409 conflict tests!
   - Built-in dynamic runtime variables available everywhere: {{timestamp}}, {{uuid}}, {{unique_email}}.
   - Always use {{unique_email}} when creating customers so repeated runs NEVER hit 409 duplicate email conflicts.
   - To obtain a valid productId dynamically, add a prerequisite:
       action: "GET /api/v1/products", headers_json: "{}", body_json: "null", extract_json: '{"product_id": "$.items[0].productId"}'
   - For GET /customers/{customerId}, POST /carts, GET /carts/{cartId}, PUT /carts/{cartId}/items/{productId}, POST /orders, GET /orders/{orderId}, POST /orders/{orderId}/cancel:
       ALWAYS self-create prerequisite resources in order (Customer -> Cart -> Set Cart Item -> Order) and pass extracted variables ({{customer_id}}, {{cart_id}}, {{product_id}}, {{order_id}}) to subsequent steps!
   - Only use a fixed non-existent valid UUID ("00000000-0000-4000-8000-000000009999") for 404 NOT_FOUND negative tests. For 422 malformed-UUID tests, use clearly invalid format variants (for example "not-a-valid-uuid"), never plausible fixture UUIDs.
   - Only invent Auth/Login prerequisites if the API spec actually defines authentication endpoints. Do NOT invent /auth/login when the API has no auth!

2. EVERY VARIABLE MUST BE DECLARED BEFORE USE:
   - Every {{var}} referenced in a prerequisite, main request, expected_body_fields, business_check, or teardown MUST be either built-in ({{timestamp}}, {{uuid}}, {{unique_email}}) or extracted by an earlier prerequisite step's `extract_json` (or `extract_vars_json` for business_check/teardown).
   - Double-check exact variable spelling (e.g., if prerequisite extracts "customer_id", use "{{customer_id}}", NEVER "{{customerId}}").

3. TEST COVERAGE & SRS ASSERTIONS:
   - Generate 10 to 12 distinct, high-value test cases for every target endpoint.
     * Include at least 1 "positive" test (happy path, 2xx status).
     * Include a separate "boundary" test for each applicable bound (minimum/maximum, minLength/maxLength, enum edge values); keep each payload valid unless the API explicitly documents boundary rejection.
     * Include a separate "negative" test for each required field where omission is meaningful, plus useful invalid type/format and documented 404/409 scenarios when supported by the endpoint contract.
     * Avoid duplicate requests/scenarios. Vary one rule at a time so each case clearly identifies its target field in field_path.
     * For MiniShop GET-by-ID operations, include distinct malformed UUID shapes, a valid-but-nonexistent UUID, and valid resources set up with different boundary data. For stateful cart/order operations, cover empty, populated, boundary-quantity, and documented conflict states.
   - For HTTP 201 resource creation tests, set expected_headers_json to '{"Location": "__not_null__"}'.
   - For 4xx negative tests, assert error.code via expected_body_fields_json when known (e.g., '{"error.code": "VALIDATION_ERROR"}', '{"error.code": "CART_EMPTY"}', '{"error.code": "CART_ALREADY_CHECKED_OUT"}', '{"error.code": "ORDER_ALREADY_CANCELLED"}', '{"error.code": "EMAIL_ALREADY_EXISTS"}', '{"error.code": "PRODUCT_NOT_FOUND"}', '{"error.code": "CUSTOMER_NOT_FOUND"}', '{"error.code": "CART_NOT_FOUND"}', '{"error.code": "ORDER_NOT_FOUND"}').
   - Set requirement_id accurately using the operation mapping when matching MiniShop SRS:
     * listProducts -> "FR-01", getProduct -> "FR-02", createCustomer -> "FR-03", getCustomer -> "FR-04",
       createCart -> "FR-05", getCart -> "FR-06", setCartItem -> "FR-07", createOrder -> "FR-08",
       getOrder -> "FR-09", cancelOrder -> "FR-10" (or "D01".."D10" for specific decision-table conflict/precedence rules).

4. TEARDOWN:
   - Only use teardown endpoints that ACTUALLY exist in the API spec (for example, POST /api/v1/orders/{{order_id}}/cancel for newly created orders; set teardown to null if no delete/cancel endpoint exists for that resource).

5. JSON STRING FIELDS & LANGUAGE (STRICT UTF-8 VIETNAMESE):
   - Always return valid JSON strings for *_json fields (e.g. "{}", "null", "{\"quantity\": 3}").
   - For JSONPath extraction, use standard JSONPath starting with "$." (e.g. "$.customerId", "$.cartId", "$.orderId", "$.items[0].productId").
   - BẮT BUỘC viết `title` bằng tiếng Việt CÓ DẤU ĐẦY ĐỦ chuẩn UTF-8 (ví dụ: "Không tìm thấy khách hàng với UUID không tồn tại", "Tạo đơn hàng thành công từ giỏ hàng hợp lệ"). TUYỆT ĐỐI KHÔNG viết tiếng Việt không dấu (cấm viết kiểu "Khong tim thay khach hang...").
   - BẮT BUỘC viết `title` bằng tiếng Việt CÓ DẤU ĐẦY ĐỦ chuẩn UTF-8 (ví dụ: "Không tìm thấy khách hàng với UUID không tồn tại", "Tạo đơn hàng thành công từ giỏ hàng hợp lệ"). TUYỆT ĐỐI KHÔNG viết tiếng Việt không dấu (cấm viết kiểu "Khong tim thay khach hang...").
"""


def build_endpoint_generation_prompt(
    endpoint_info: Dict[str, Any],
    all_endpoints_summary: List[Dict[str, Any]],
) -> str:
    return (
        "Generate portable, self-provisioning declarative API test cases for the TARGET ENDPOINT below.\n\n"
        "Generate portable, self-provisioning declarative API test cases for the TARGET ENDPOINT below.\n\n"
        "=== ALL ENDPOINTS IN THIS API (for prerequisites & teardown awareness) ===\n"
        f"{json.dumps(all_endpoints_summary, ensure_ascii=False, indent=2)}\n\n"
        "=== TARGET ENDPOINT ===\n"
        f"{json.dumps(endpoint_info, ensure_ascii=False, indent=2)}\n\n"
        "Return 10 to 12 distinct test cases for this endpoint, "
        "covering positive, per-field boundary, and per-required-field negative scenarios. "
        "Do not invent constraints or duplicate scenarios; vary one rule at a time and set field_path to the rule under test. "
        "Remember: NEVER hardcode seeded customer/cart/order fixture UUIDs; ALWAYS self-create prerequisites "
        "and verify every {{var}} is extracted before use with identical spelling."
    )


def build_auto_heal_prompt(
    endpoint_info: Dict[str, Any],
    broken_tests: List[Dict[str, Any]],
) -> str:
    return (
        "The Static Validation Gate found schema or undeclared-variable errors in the following generated test cases.\n"
        "Fix ONLY what is broken so each test case passes validation with status 'Valid':\n"
        "- If a {{var}} is reported as undeclared/unextracted, either add the missing prerequisite step with extract_json "
        "or fix the variable name mismatch between prerequisite.extract and request/teardown.\n"
        "- If body/params violate schema, fix them according to body_schema and params_schema.\n\n"
        "The Static Validation Gate found schema or undeclared-variable errors in the following generated test cases.\n"
        "Fix ONLY what is broken so each test case passes validation with status 'Valid':\n"
        "- If a {{var}} is reported as undeclared/unextracted, either add the missing prerequisite step with extract_json "
        "or fix the variable name mismatch between prerequisite.extract and request/teardown.\n"
        "- If body/params violate schema, fix them according to body_schema and params_schema.\n\n"
        "=== TARGET ENDPOINT SCHEMA ===\n"
        f"{json.dumps(endpoint_info, ensure_ascii=False, indent=2)}\n\n"
        "=== FAILED TEST CASES & VALIDATION ERRORS ===\n"
        f"{json.dumps(broken_tests, ensure_ascii=False, indent=2)}\n\n"
        "Return the corrected test cases in the exact same structured format."
    )
