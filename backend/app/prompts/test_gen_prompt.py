import json
from typing import Any, Dict, List, Optional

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

3. TEST COVERAGE, ISTQB DESIGN TECHNIQUES & SRS ASSERTIONS:
   - Generate 12 to 18 distinct, high-value test cases for every target endpoint by systematically applying ALL ISTQB black-box test design techniques stated in the SRS, and prefix each `title` with its technique tag (`[EP]`, `[BVA]`, `[Decision Table]`, `[State Transition]`):
     * **EP (Equivalence Partitioning):** Cover every valid and invalid equivalence class (e.g., existing UUID / valid unknown UUID / malformed UUID; omitted / matching / non-matching / invalid SKU; new email / duplicate after lowercase trim / invalid email; valid integer / float / string / boolean / null / omitted required field; extra undeclared field for `additionalProperties: false`).
     * **BVA (Three-Value Boundary Value Analysis):** For EVERY numeric (`minimum`/`maximum`) and string-length (`minLength`/`maxLength`) rule, test around the exact bounds `{min-1, min, min+1, max-1, max, max+1}` (e.g., `quantity`: `0, 1, 2, 98, 99, 100`; `name` after trim: `0, 1, 2, 99, 100, 101`; `sku`: `0, 1, 2, 39, 40, 41`; `email`: `253, 254, 255`). Use `test_type="boundary"` for in-range edge values (e.g. min, min+1, max-1, max) and `test_type="negative"` (expecting 422) for out-of-range off-by-one values (min-1, max+1) so Static Validation Gate passes cleanly!
     * **Decision Table Testing (Error Precedence & Multi-Condition Combinations):** Cover every applicable rule in the SRS Decision Table (e.g., D01–D10) AND multi-error combinations where 2+ conditions fail simultaneously (e.g., `CHECKED_OUT` cart + nonexistent `productId` -> D03 `409 CART_ALREADY_CHECKED_OUT` takes precedence over D04 `404`; invalid input/malformed UUID + nonexistent cart -> D01 `422 VALIDATION_ERROR` takes precedence over D02 `404`).
     * **State Transition Testing:** Cover both valid transitions (`None -> OPEN -> CHECKED_OUT/PLACED -> CANCELLED`) and rejected transitions (`PUT` on `CHECKED_OUT`, checkout empty cart, double checkout, double cancel). For rejected transitions, attach `business_check` (`GET`) to confirm persisted entity status/data was NOT corrupted!
     * Avoid duplicate requests/scenarios. Clearly identify the tested rule/condition in `field_path`.
   - For HTTP 201 resource creation tests, set expected_headers_json to '{"Location": "__not_null__"}'.
   - For 4xx negative tests, assert error.code via expected_body_fields_json when known (e.g., '{"error.code": "VALIDATION_ERROR"}', '{"error.code": "CART_EMPTY"}', '{"error.code": "CART_ALREADY_CHECKED_OUT"}', '{"error.code": "ORDER_ALREADY_CANCELLED"}', '{"error.code": "EMAIL_ALREADY_EXISTS"}', '{"error.code": "PRODUCT_NOT_FOUND"}', '{"error.code": "CUSTOMER_NOT_FOUND"}', '{"error.code": "CART_NOT_FOUND"}', '{"error.code": "ORDER_NOT_FOUND"}').
   - Set requirement_id accurately using the SRS requirement IDs assigned in the checklist (e.g., FR-01..FR-10, D01..D10, API-01..API-04, DATA-01..DATA-03, TX-01..TX-05, SCN-01..SCN-03).

4. TEARDOWN:
   - Only use teardown endpoints that ACTUALLY exist in the API spec (for example, POST /api/v1/orders/{{order_id}}/cancel for newly created orders; set teardown to null if no delete/cancel endpoint exists for that resource).

5. JSON STRING FIELDS & LANGUAGE (STRICT UTF-8 VIETNAMESE):
   - Always return valid JSON strings for *_json fields (e.g. "{}", "null", "{\"quantity\": 3}").
   - For JSONPath extraction, use standard JSONPath starting with "$." (e.g. "$.customerId", "$.cartId", "$.orderId", "$.items[0].productId").
   - BẮT BUỘC viết `title` bằng tiếng Việt CÓ DẤU ĐẦY ĐỦ chuẩn UTF-8 (ví dụ: "Không tìm thấy khách hàng với UUID không tồn tại", "Tạo đơn hàng thành công từ giỏ hàng hợp lệ"). TUYỆT ĐỐI KHÔNG viết tiếng Việt không dấu (cấm viết kiểu "Khong tim thay khach hang...").
"""


def _prepare_srs_context_for_prompt(srs_context: str, max_chars: int = 32000) -> str:
    """Keep the full SRS including Test Design (EP/BVA/Decision Table/State Transition) sections."""
    text = srs_context.strip()
    if len(text) <= max_chars:
        return text
    # If an unusually large SRS exceeds max_chars, keep head (requirements/tables) + tail (Section 7 test design)
    head_len = int(max_chars * 0.65)
    tail_len = max_chars - head_len
    return text[:head_len] + "\n\n...[truncated middle]...\n\n" + text[-tail_len:]


def build_endpoint_generation_prompt(
    endpoint_info: Dict[str, Any],
    all_endpoints_summary: List[Dict[str, Any]],
    assigned_srs_requirements: Optional[List[Dict[str, Any]]] = None,
    srs_context: Optional[str] = None,
) -> str:
    sections: List[str] = [
        "Generate portable, self-provisioning declarative API test cases for the TARGET ENDPOINT below.\n",
        "=== ALL ENDPOINTS IN THIS API (for prerequisites & teardown awareness) ===\n"
        f"{json.dumps(all_endpoints_summary, ensure_ascii=False, indent=2)}\n",
        "=== TARGET ENDPOINT (Developer Swagger/OpenAPI Output) ===\n"
        f"{json.dumps(endpoint_info, ensure_ascii=False, indent=2)}\n",
    ]

    if assigned_srs_requirements:
        req_ids = [r.get("req_id", "") for r in assigned_srs_requirements if r.get("req_id")]
        sections.append(
            "=== MANDATORY SRS REQUIREMENT CHECKLIST ASSIGNED TO THIS ENDPOINT ===\n"
            f"{json.dumps(assigned_srs_requirements, ensure_ascii=False, indent=2)}\n"
            "HARD COVERAGE REQUIREMENT (NON-NEGOTIABLE):\n"
            f"- You MUST generate at least 1 valid, executable test case for EVERY SINGLE req_id in: {json.dumps(req_ids, ensure_ascii=False)}.\n"
            "- Set each test case's `requirement_id` field to the EXACT matching `req_id` from the checklist above.\n"
            "- Explicitly test every business rule, normalization (trim/case), calculated total, snapshot, Location header, error precedence (D01-D10), and error.code described in the SRS.\n"
            "- Zero checklist items may be omitted.\n"
        )

    sections.append(
        "=== MANDATORY ISTQB TEST DESIGN TECHNIQUES (FROM SRS) ===\n"
        "You MUST apply all applicable techniques explicitly described in the SRS and label each title with its tag:\n"
        "1. [EP] Equivalence Partitioning: valid classes AND invalid classes (missing fields, wrong types: float/string/bool/null, malformed UUID, unknown valid UUID, extra undeclared field).\n"
        "2. [BVA] Three-Value Boundary Value Analysis: test {min-1, min, min+1, max-1, max, max+1} for every numeric range and string length limit (after trimming/normalization).\n"
        "3. [Decision Table] Decision Table & Error Precedence: test every applicable decision rule (e.g., D01-D10) AND multi-error combinations (e.g., checked-out cart + missing product -> 409 wins over 404; invalid input + missing cart -> 422 wins over 404).\n"
        "4. [State Transition] State Transition & Persistence: test valid and invalid state transitions; after a rejected operation (409/422), add `business_check` (GET) to verify persisted state stayed intact.\n"
    )

    if srs_context:
        sections.append(
            "=== FULL SRS / BUSINESS REQUIREMENTS DOCUMENT ===\n"
            f"{_prepare_srs_context_for_prompt(srs_context, max_chars=32000)}\n"
        )

    sections.append(
        "Return 12 to 18 distinct test cases for this endpoint, "
        "systematically covering EP, 3-value BVA, Decision Table (including multi-error precedence), State Transition, AND 100% of the assigned SRS requirements above. "
        "Do not invent constraints or duplicate scenarios; vary one rule or decision-table combination at a time and set field_path to the rule under test. "
        "Remember: NEVER hardcode seeded customer/cart/order fixture UUIDs; ALWAYS self-create prerequisites "
        "and verify every {{var}} is extracted before use with identical spelling."
    )
    return "\n".join(sections)


def build_srs_gap_fill_prompt(
    endpoint_info: Dict[str, Any],
    all_endpoints_summary: List[Dict[str, Any]],
    missing_srs_requirements: List[Dict[str, Any]],
    existing_titles: List[str],
    srs_context: Optional[str] = None,
) -> str:
    missing_ids = [r.get("req_id", "") for r in missing_srs_requirements if r.get("req_id")]
    parts = [
        "SRS COVERAGE AUDIT FAILED — MANDATORY GAP-FILL PASS.\n"
        "The initial test generation missed the following SRS requirements assigned to this endpoint.\n"
        f"YOU MUST generate at least 1 valid, schema-compliant, self-provisioning test case for EACH missing req_id: {json.dumps(missing_ids, ensure_ascii=False)}.\n"
        "Apply the SRS test design techniques ([EP], [BVA], [Decision Table], [State Transition]) and set `requirement_id` to the EXACT `req_id` from the missing list below.\n",
        "=== MISSING SRS REQUIREMENTS TO COVER NOW ===\n"
        f"{json.dumps(missing_srs_requirements, ensure_ascii=False, indent=2)}\n",
        "=== TARGET ENDPOINT SCHEMA ===\n"
        f"{json.dumps(endpoint_info, ensure_ascii=False, indent=2)}\n",
        "=== ALL ENDPOINTS IN THIS API (for prerequisites/teardown) ===\n"
        f"{json.dumps(all_endpoints_summary, ensure_ascii=False, indent=2)}\n",
        "=== ALREADY GENERATED TITLES (do NOT duplicate) ===\n"
        f"{json.dumps(existing_titles[:25], ensure_ascii=False, indent=2)}\n",
    ]
    if srs_context:
        parts.append(
            "=== FULL SRS REFERENCE ===\n"
            f"{_prepare_srs_context_for_prompt(srs_context, max_chars=28000)}\n"
        )
    parts.append(
        "Return ONLY the new gap-fill test cases covering the missing SRS requirements above, "
        "prefixed with [EP]/[BVA]/[Decision Table]/[State Transition], with full Vietnamese UTF-8 diacritics in `title`, valid Swagger schema compliance, and exact `requirement_id`."
    )
    return "\n".join(parts)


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
        "=== TARGET ENDPOINT SCHEMA ===\n"
        f"{json.dumps(endpoint_info, ensure_ascii=False, indent=2)}\n\n"
        "=== FAILED TEST CASES & VALIDATION ERRORS ===\n"
        f"{json.dumps(broken_tests, ensure_ascii=False, indent=2)}\n\n"
        "Return the corrected test cases in the exact same structured format."
    )
