import json
import logging
import re
from typing import Any, Dict, List, Optional

from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from app.core.config import (
    get_gemini_key_model_slots,
    mark_slot_cooldown,
    settings,
)
from app.db.models import EndpointModel
from app.schemas.contracts import (
    SrsCoverageStatus,
    SrsMappingSummary,
    SrsRequirementMappingItem,
)
from app.skills import load_skill_prompt

logger = logging.getLogger(__name__)


class SrsMappingBatchDTO(BaseModel):
    items: List[SrsRequirementMappingItem] = Field(default_factory=list)


def _endpoints_context(endpoints: List[EndpointModel]) -> List[Dict[str, Any]]:
    result = []
    for ep in endpoints:
        rules = ep.rules_json or {}
        result.append(
            {
                "endpoint": f"{ep.method} {ep.path}",
                "operation_id": rules.get("_operation_id", ""),
                "summary": ep.summary or "",
                "params": list((ep.params_schema or {}).keys()),
                "body_required": (ep.body_schema or {}).get("required", []),
                "response_codes": sorted((rules.get("_response_schemas") or {}).keys()),
            }
        )
    return result


def _call_gemini_srs_mapper(
    srs_content: str,
    endpoints: List[EndpointModel],
) -> List[SrsRequirementMappingItem]:
    skill_instruction = load_skill_prompt("qa-srs-mapper")
    ep_ctx = _endpoints_context(endpoints)
    prompt = (
        "Compare the Software Requirements Specification (SRS) below against the Developer's Swagger/OpenAPI endpoints.\n"
        "Extract every distinct requirement and classify whether Swagger covers its business rules.\n\n"
        "=== SWAGGER / OPENAPI ENDPOINTS ===\n"
        f"{json.dumps(ep_ctx, ensure_ascii=False, indent=2)}\n\n"
        "=== SRS / BUSINESS REQUIREMENTS ===\n"
        f"{srs_content[:32000]}\n\n"
        "Return structured mapping items with Vietnamese descriptions (full UTF-8 diacritics)."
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
                "response_schema": SrsMappingBatchDTO,
                "temperature": 0.1,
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
                return SrsMappingBatchDTO.model_validate(resp.parsed).items
            if resp.text:
                return SrsMappingBatchDTO.model_validate_json(resp.text).items
        except Exception as exc:
            msg = str(exc)
            msg_low = msg.lower()
            if any(
                k in msg
                for k in ("404", "NOT_FOUND", "429", "RESOURCE_EXHAUSTED", "503", "UNAVAILABLE", "504", "DEADLINE_EXCEEDED", "API_KEY_INVALID", "403")
            ) or "disconnected" in msg_low or "timeout" in msg_low:
                cooldown_s = 600.0 if ("PerDay" in msg or "API_KEY_INVALID" in msg or "403" in msg) else 90.0
                mark_slot_cooldown(key_idx, model_name, cooldown_s)
                logger.info("SRS mapper failover from key#%d %s: %s", key_idx + 1, model_name, msg[:120])
                continue
            raise
    return []


# ==========================================
# DETERMINISTIC RULE-BASED FALLBACK MAPPER
# ==========================================
_REQ_LINE_RE = re.compile(
    r"^\s*(?:[-*]\s*)?\*{0,2}((?:FR|API|DATA|TX|SCN|OPS|REQ|NFR)-\d+(?:\.\.(?:TX|FR|API)-\d+)?)\*{0,2}\s*(?:\(([^)]*)\))?\s*[:\-–]\s*(.+)$"
)


def _infer_category(req_id: str) -> str:
    prefix = req_id.split("-", 1)[0].upper()
    return {
        "FR": "FUNCTIONAL",
        "API": "CONTRACT",
        "DATA": "DATA",
        "TX": "CONCURRENCY",
        "SCN": "WORKFLOW",
        "OPS": "OPERATIONAL",
    }.get(prefix, "FUNCTIONAL")


def _rule_based_srs_mapping(
    srs_content: str,
    endpoints: List[EndpointModel],
) -> List[SrsRequirementMappingItem]:
    ep_entries = [
        (
            f"{ep.method} {ep.path}",
            ep.method.upper(),
            ep.path.lower(),
            ((ep.rules_json or {}).get("_operation_id") or "").lower(),
            (ep.summary or "").lower(),
        )
        for ep in endpoints
    ]

    items: List[SrsRequirementMappingItem] = []
    seen_req_ids: Dict[str, int] = {}
    for raw_line in srs_content.splitlines():
        m = _REQ_LINE_RE.match(raw_line)
        if not m:
            continue
        req_id = m.group(1).strip()
        req_key = req_id.upper()
        hint = (m.group(2) or "").strip()
        desc = m.group(3).strip()
        full_lower = f"{hint} {desc}".lower()
        cat = _infer_category(req_id)

        matched: List[str] = []
        for label, method, path_l, op_id, summary in ep_entries:
            if op_id and op_id in full_lower:
                matched.append(label)
            elif path_l in full_lower or f"{method.lower()} {path_l}" in full_lower:
                matched.append(label)

        # Secondary keyword match for cross-cutting requirements (API-xx, DATA-xx)
        if not matched:
            if req_id.startswith("API-"):
                if "health" in full_lower and "/health" not in " ".join(p for _, _, p, _, _ in ep_entries):
                    matched = [label for label, *_ in ep_entries]
                else:
                    matched = [label for label, *_ in ep_entries]
            elif "order" in full_lower or "checkout" in full_lower:
                matched = [label for label, _, p, _, _ in ep_entries if "/orders" in p]
            elif "cart" in full_lower:
                matched = [label for label, _, p, _, _ in ep_entries if "/carts" in p]
            elif "customer" in full_lower:
                matched = [label for label, _, p, _, _ in ep_entries if "/customers" in p]
            elif "product" in full_lower:
                matched = [label for label, _, p, _, _ in ep_entries if "/products" in p]

        matched = list(dict.fromkeys(matched))

        # Determine coverage status
        status: SrsCoverageStatus
        gap_detail = ""
        recommended: List[str] = []

        if cat == "OPERATIONAL" or ("/health/" in full_lower and not any("/health" in p for _, _, p, _, _ in ep_entries)):
            status = "MISSING_IN_SWAGGER"
            matched = []
            gap_detail = "Yêu cầu vận hành (/health/live, /health/ready) nằm ngoài hợp đồng OpenAPI/Swagger."
            recommended = ["Bổ sung smoke test kiểm tra GET /health/live (200) và GET /health/ready (200/503)."]
        elif cat == "CONCURRENCY":
            status = "PARTIAL"
            gap_detail = "Swagger chỉ mô tả schema đơn lẻ, chưa đặc tả được tính nguyên tử transaction và race condition đồng thời (concurrent requests)."
            recommended = ["Bổ sung test gửi 2 request song song kiểm tra chỉ 1 thành công (201/200) và 1 bị chặn (409)."]
        elif not matched:
            status = "MISSING_IN_SWAGGER"
            gap_detail = "Không tìm thấy endpoint tương ứng trong file Swagger hiện tại."
            recommended = [f"Xác nhận lại với Developer về API đáp ứng yêu cầu {req_id}."]
        else:
            nuanced_keywords = ("trim", "uppercase", "lowercase", "precedence", "snapshot", "calculates", "location", "error.code", "idempotent")
            has_business_nuance = any(k in full_lower for k in nuanced_keywords)
            if has_business_nuance:
                status = "PARTIAL"
                gap_detail = "Endpoint đã có trong Swagger nhưng các quy tắc nghiệp vụ sâu (chuẩn hóa dữ liệu, thứ tự ưu tiên lỗi D01–D10, header Location, snapshot giá hoặc error.code) chỉ có trong SRS — cần bổ sung assertion Tier 3."
                recommended = [
                    f"Bổ sung test kiểm chứng quy tắc nghiệp vụ đặc thù của {req_id} (error.code, Location header, hoặc trạng thái sau lệnh từ chối)."
                ]
            else:
                status = "COVERED"
                gap_detail = "Swagger đã mô tả đầy đủ endpoint, tham số, ràng buộc schema và mã lỗi chính."
                recommended = [f"Sinh đủ bộ Positive, Boundary và Negative cho {req_id}."]

        title_text = hint if hint else (desc[:85] + ("..." if len(desc) > 85 else ""))
        new_item = SrsRequirementMappingItem(
            req_id=req_id,
            title=title_text,
            category=cat,
            coverage_status=status,
            mapped_endpoints=matched[:10],
            gap_detail=gap_detail,
            recommended_tests=recommended,
        )
        if req_key in seen_req_ids:
            existing = items[seen_req_ids[req_key]]
            merged_eps = list(dict.fromkeys(existing.mapped_endpoints + new_item.mapped_endpoints))[:10]
            if len(new_item.title) > len(existing.title):
                items[seen_req_ids[req_key]] = new_item.model_copy(
                    update={"mapped_endpoints": merged_eps}
                )
            elif merged_eps != existing.mapped_endpoints:
                items[seen_req_ids[req_key]] = existing.model_copy(
                    update={"mapped_endpoints": merged_eps}
                )
        else:
            seen_req_ids[req_key] = len(items)
            items.append(new_item)

    # Generic paragraph fallback if SRS has no FR-/API- codes
    if not items:
        lines = [ln.strip("-*• ").strip() for ln in srs_content.splitlines() if len(ln.strip()) > 15]
        for idx, line in enumerate(lines[:12], start=1):
            items.append(
                SrsRequirementMappingItem(
                    req_id=f"REQ-{idx:02d}",
                    title=line[:90],
                    category="FUNCTIONAL",
                    coverage_status="PARTIAL" if endpoints else "MISSING_IN_SWAGGER",
                    mapped_endpoints=[ep_entries[0][0]] if endpoints else [],
                    gap_detail="Cần đối chiếu chi tiết ràng buộc nghiệp vụ với Swagger.",
                    recommended_tests=[f"Kiểm thử chức năng cho REQ-{idx:02d}."],
                )
            )
    return items


def build_srs_summary(items: List[SrsRequirementMappingItem]) -> SrsMappingSummary:
    total = len(items)
    covered = sum(1 for i in items if i.coverage_status == "COVERED")
    partial = sum(1 for i in items if i.coverage_status == "PARTIAL")
    missing = sum(1 for i in items if i.coverage_status == "MISSING_IN_SWAGGER")
    # Weighted coverage: COVERED=1.0, PARTIAL=0.5, MISSING=0.0
    score = ((covered + 0.5 * partial) / total * 100.0) if total else 0.0
    return SrsMappingSummary(
        total_requirements=total,
        covered=covered,
        partial=partial,
        missing_in_swagger=missing,
        srs_coverage_pct=round(score, 1),
    )


def _merge_ai_and_rule_based_items(
    ai_items: List[SrsRequirementMappingItem],
    rule_items: List[SrsRequirementMappingItem],
) -> List[SrsRequirementMappingItem]:
    """Guarantee zero SRS requirements are dropped if the LLM summarizes/skips items."""
    if not ai_items:
        return rule_items
    if not rule_items:
        return ai_items

    ai_by_id = {i.req_id.strip().upper(): i for i in ai_items if i.req_id.strip()}
    merged: List[SrsRequirementMappingItem] = []
    seen: set[str] = set()

    for rule_item in rule_items:
        key = rule_item.req_id.strip().upper()
        seen.add(key)
        ai_item = ai_by_id.get(key)
        if ai_item is None:
            # Handle range prefix match like TX-01..TX-05 vs TX-01
            base_prefix = key.split("..", 1)[0]
            ai_item = ai_by_id.get(base_prefix)
            if ai_item is not None:
                seen.add(base_prefix)

        if ai_item is not None:
            # Preserve rule-based Swagger endpoints if AI wrongly marked an API-backed req as missing
            if (
                ai_item.coverage_status == "MISSING_IN_SWAGGER"
                and rule_item.coverage_status != "MISSING_IN_SWAGGER"
                and rule_item.mapped_endpoints
            ):
                ai_item = ai_item.model_copy(
                    update={
                        "req_id": rule_item.req_id,
                        "coverage_status": rule_item.coverage_status,
                        "mapped_endpoints": rule_item.mapped_endpoints,
                    }
                )
            else:
                ai_item = ai_item.model_copy(update={"req_id": rule_item.req_id})
            merged.append(ai_item)
        else:
            merged.append(rule_item)

    # Keep any extra nuanced requirements discovered by AI (e.g. D01..D10) not in regex list
    for ai_item in ai_items:
        key = ai_item.req_id.strip().upper()
        if key and key not in seen:
            seen.add(key)
            merged.append(ai_item)

    return merged


def map_srs_to_swagger(
    srs_content: str,
    endpoints: List[EndpointModel],
) -> tuple[SrsMappingSummary, List[SrsRequirementMappingItem]]:
    use_gemini = settings.has_gemini_key
    ai_items: List[SrsRequirementMappingItem] = []

    if use_gemini:
        try:
            ai_items = _call_gemini_srs_mapper(srs_content, endpoints)
        except Exception as exc:
            logger.warning("Gemini SRS mapping failed, falling back to rule-based: %s", exc)

    rule_items = _rule_based_srs_mapping(srs_content, endpoints)
    items = _merge_ai_and_rule_based_items(ai_items, rule_items)

    return build_srs_summary(items), items
