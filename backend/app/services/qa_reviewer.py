import json
import logging
from typing import Any, Dict, List, Optional

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from app.core.config import (
    get_gemini_key_model_slots,
    mark_slot_cooldown,
    settings,
)
from app.db.models import EndpointModel, TestCaseModel
from app.db import crud
from app.schemas.contracts import (
    DeclarativeTestSpec,
    ReviewVerdict,
    TestCaseReviewItem,
    TestReviewResponse,
)
from app.skills import load_skill_prompt

logger = logging.getLogger(__name__)

SEEDED_FIXTURE_UUIDS = {
    "00000000-0000-4000-8000-000000000201",
    "00000000-0000-4000-8000-000000000202",
    "00000000-0000-4000-8000-000000000301",
    "00000000-0000-4000-8000-000000000302",
    "00000000-0000-4000-8000-000000000303",
    "00000000-0000-4000-8000-000000000304",
    "00000000-0000-4000-8000-000000000305",
    "00000000-0000-4000-8000-000000000401",
    "00000000-0000-4000-8000-000000000402",
}


class ReviewBatchDTO(BaseModel):
    suite_gaps: List[str] = Field(default_factory=list)
    items: List[TestCaseReviewItem] = Field(default_factory=list)


def _deterministic_review_one(
    spec: DeclarativeTestSpec,
    endpoint: Optional[EndpointModel],
) -> TestCaseReviewItem:
    score = 100
    issues: List[str] = []
    suggestions: List[str] = []

    req_dump = json.dumps(spec.request.model_dump(mode="json"))

    # 1. Validation Gate status
    if spec.validation_status == "Invalid Schema":
        score -= 45
        issues.append(f"Chưa vượt qua Static Validation Gate: {'; '.join(spec.validation_errors[:2])}")
        suggestions.append("Sửa lại cấu trúc payload/path theo đúng OpenAPI schema và chạy Re-Validate.")
    elif spec.validation_status == "Warning":
        score -= 15
        issues.append(f"Có cảnh báo Validation Gate: {'; '.join(spec.validation_errors[:2])}")
        suggestions.append("Kiểm tra lại biến động {{...}} hoặc expected_status theo Swagger.")

    # 2. Seeded fixture check
    if spec.test_type in ("positive", "boundary") and any(u in req_dump for u in SEEDED_FIXTURE_UUIDS):
        score -= 30
        issues.append("Đang dùng fixture UUID cứng từ dữ liệu mẫu — sẽ fail khi sang Backend V2 (DB độc lập).")
        suggestions.append("Thay bằng chuỗi prerequisites tự tạo dữ liệu (Self-Provisioning).")

    # 3. Dynamic email check for POST /customers
    if spec.request.method == "POST" and "/customers" in spec.request.path and spec.test_type == "positive":
        body = spec.request.body if isinstance(spec.request.body, dict) else {}
        email_val = str(body.get("email", ""))
        if "{{" not in email_val:
            score -= 20
            issues.append("Tạo customer positive với email tĩnh dễ bị lỗi 409 EMAIL_ALREADY_EXISTS khi chạy lặp lại.")
            suggestions.append("Đổi email thành '{{unique_email}}' để đảm bảo Reproducibility 100%.")

    # 4. SRS assertions strength
    if spec.assertions.expected_status == 201:
        headers_keys = {k.lower() for k in (spec.assertions.expected_headers or {}).keys()}
        if "location" not in headers_keys:
            score -= 10
            issues.append("HTTP 201 chưa assert header 'Location' theo yêu cầu SRS API-01.")
            suggestions.append("Thêm expected_headers: {'Location': '__not_null__'}.")

    if spec.assertions.expected_status >= 400:
        body_keys = set((spec.assertions.expected_body_fields or {}).keys())
        if "error.code" not in body_keys:
            score -= 10
            issues.append(f"Test lỗi {spec.assertions.expected_status} chưa assert mã lỗi nghiệp vụ 'error.code' theo SRS API-03.")
            suggestions.append("Thêm expected_body_fields: {'error.code': '<MÃ_LỖI_SRS>'}.")

    # 5. Teardown check for POST /orders positive
    if (
        spec.request.method == "POST"
        and spec.request.path.rstrip("/").endswith("/orders")
        and spec.test_type == "positive"
        and spec.teardown is None
    ):
        score -= 10
        issues.append("Tạo đơn hàng mới nhưng chưa cấu hình teardown hủy đơn (POST /api/v1/orders/{{order_id}}/cancel).")
        suggestions.append("Bổ sung teardown để dọn đơn hàng ảo sau khi kiểm thử xong.")

    # 6. Requirement traceability
    if not spec.requirement_id:
        score -= 5
        suggestions.append("Bổ sung requirement_id (vd FR-01..FR-10) để dễ truy vết theo SRS.")

    score = max(0, min(100, score))
    verdict: ReviewVerdict
    if score >= 85 and spec.validation_status != "Invalid Schema":
        verdict = "APPROVED"
    elif score >= 60:
        verdict = "NEEDS_REVISION"
    else:
        verdict = "REJECTED"

    return TestCaseReviewItem(
        test_id=spec.test_id,
        verdict=verdict,
        quality_score=score,
        issues=issues,
        suggestions=suggestions,
    )


def _compute_suite_gaps(
    specs: List[DeclarativeTestSpec],
    endpoints: List[EndpointModel],
) -> List[str]:
    gaps: List[str] = []
    by_ep: Dict[str, set] = {}
    for tc in specs:
        by_ep.setdefault(tc.endpoint_id, set()).add(tc.test_type)

    ep_map = {e.id: e for e in endpoints}
    for ep_id, types_present in by_ep.items():
        ep = ep_map.get(ep_id)
        if not ep:
            continue
        missing_types = {"positive", "negative", "boundary"} - types_present
        if missing_types:
            gaps.append(
                f"{ep.method} {ep.path}: thiếu nhóm test {', '.join(sorted(missing_types))}."
            )
    return gaps[:8]


def _call_gemini_senior_review(
    specs: List[DeclarativeTestSpec],
    endpoints: List[EndpointModel],
    srs_content: Optional[str],
) -> Optional[ReviewBatchDTO]:
    skill_instruction = load_skill_prompt("qa-senior-reviewer")
    ep_map = {e.id: f"{e.method} {e.path}" for e in endpoints}
    compact_tests = [
        {
            "test_id": tc.test_id,
            "endpoint": ep_map.get(tc.endpoint_id, tc.request.path),
            "requirement_id": tc.requirement_id,
            "test_type": tc.test_type,
            "title": tc.title,
            "validation_status": tc.validation_status,
            "validation_errors": tc.validation_errors,
            "prerequisites_count": len(tc.prerequisites),
            "request": tc.request.model_dump(mode="json"),
            "assertions": tc.assertions.model_dump(mode="json"),
            "has_teardown": tc.teardown is not None,
        }
        for tc in specs[:25]
    ]

    prompt = (
        "Perform a QA Senior peer review of the following API test cases against the SRS & OpenAPI contract.\n"
        "Return a review item for EVERY test_id in the input list, plus overall suite_gaps.\n\n"
        f"=== SRS CONTEXT (optional) ===\n{(srs_content or 'Không cung cấp SRS riêng — đối chiếu theo OpenAPI contract & chuẩn QA.')[:5000]}\n\n"
        f"=== TEST CASES TO REVIEW ({len(compact_tests)}) ===\n"
        f"{json.dumps(compact_tests, ensure_ascii=False, indent=2)}\n\n"
        "All issues, suggestions, and suite_gaps MUST be concise Vietnamese with full UTF-8 diacritics."
    )

    slots = get_gemini_key_model_slots(
        settings.GEMINI_API_KEYS,
        settings.GEMINI_MODEL,
        settings.GEMINI_FALLBACK_MODELS,
    )
    clients_by_key: Dict[int, genai.Client] = {}
    for key_idx, api_key, model_name in slots:
        client = clients_by_key.get(key_idx)
        if client is None:
            client = genai.Client(
                api_key=api_key,
                http_options=types.HttpOptions(timeout=settings.GEMINI_TIMEOUT_MS),
            )
            clients_by_key[key_idx] = client
        try:
            config_kwargs: Dict[str, Any] = {
                "system_instruction": skill_instruction,
                "response_mime_type": "application/json",
                "response_schema": ReviewBatchDTO,
                "temperature": 0.15,
            }
            if model_name.startswith(("gemini-2.5", "gemini-3.5")):
                try:
                    resp = client.models.generate_content(
                        model=model_name,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            **config_kwargs,
                            thinking_config=types.ThinkingConfig(thinking_budget=256),
                        ),
                    )
                except Exception as exc:
                    if "thinking" in str(exc).lower() or "400" in str(exc):
                        resp = client.models.generate_content(
                            model=model_name,
                            contents=prompt,
                            config=types.GenerateContentConfig(**config_kwargs),
                        )
                    else:
                        raise
            else:
                resp = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(**config_kwargs),
                )

            if resp.parsed is not None:
                return ReviewBatchDTO.model_validate(resp.parsed)
            if resp.text:
                return ReviewBatchDTO.model_validate_json(resp.text)
        except Exception as exc:
            msg = str(exc)
            msg_low = msg.lower()
            if any(
                k in msg
                for k in ("404", "NOT_FOUND", "429", "RESOURCE_EXHAUSTED", "503", "UNAVAILABLE", "504", "DEADLINE_EXCEEDED", "API_KEY_INVALID", "403")
            ) or "disconnected" in msg_low or "timeout" in msg_low:
                cooldown_s = 600.0 if ("PerDay" in msg or "API_KEY_INVALID" in msg or "403" in msg) else 90.0
                mark_slot_cooldown(key_idx, model_name, cooldown_s)
                logger.info("QA Senior Reviewer failover from key#%d %s: %s", key_idx + 1, model_name, msg[:120])
                continue
            raise
    return None


def review_test_cases(
    test_rows: List[TestCaseModel],
    all_endpoints: List[EndpointModel],
    srs_content: Optional[str] = None,
) -> TestReviewResponse:
    ep_map = {e.id: e for e in all_endpoints}
    specs = [crud.to_declarative_test_spec(r) for r in test_rows]

    use_gemini = settings.has_gemini_key
    ai_map: Dict[str, TestCaseReviewItem] = {}
    suite_gaps: List[str] = []

    if use_gemini and specs:
        try:
            ai_batch = _call_gemini_senior_review(specs, all_endpoints, srs_content)
            if ai_batch:
                ai_map = {item.test_id: item for item in ai_batch.items}
                suite_gaps = list(ai_batch.suite_gaps)
        except Exception as exc:
            logger.warning("Gemini QA Senior Review failed, using deterministic reviewer: %s", exc)

    # Merge AI review with deterministic audit so EVERY test_id is guaranteed a complete review
    final_items: List[TestCaseReviewItem] = []
    for tc in specs:
        det = _deterministic_review_one(tc, ep_map.get(tc.endpoint_id))
        if tc.test_id in ai_map:
            ai_item = ai_map[tc.test_id]
            merged_issues = list(dict.fromkeys(det.issues + ai_item.issues))
            merged_sugg = list(dict.fromkeys(det.suggestions + ai_item.suggestions))
            merged_score = min(ai_item.quality_score, det.quality_score)
            verdict = ai_item.verdict
            if det.verdict == "REJECTED":
                verdict = "REJECTED"
            elif det.verdict == "NEEDS_REVISION" and verdict == "APPROVED":
                verdict = "NEEDS_REVISION"
            final_items.append(
                TestCaseReviewItem(
                    test_id=tc.test_id,
                    verdict=verdict,
                    quality_score=merged_score,
                    issues=merged_issues,
                    suggestions=merged_sugg,
                )
            )
        else:
            final_items.append(det)

    det_gaps = _compute_suite_gaps(specs, all_endpoints)
    suite_gaps = list(dict.fromkeys(suite_gaps + det_gaps))

    total = len(final_items)
    avg_score = round(sum(i.quality_score for i in final_items) / total, 1) if total else 0.0
    return TestReviewResponse(
        skill_used="qa-senior-reviewer",
        average_score=avg_score,
        approved=sum(1 for i in final_items if i.verdict == "APPROVED"),
        needs_revision=sum(1 for i in final_items if i.verdict == "NEEDS_REVISION"),
        rejected=sum(1 for i in final_items if i.verdict == "REJECTED"),
        suite_gaps=suite_gaps,
        items=final_items,
    )
