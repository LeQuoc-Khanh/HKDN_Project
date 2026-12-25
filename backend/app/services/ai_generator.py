"""Hybrid Gemini generator for schema-bound declarative API test specifications.

This module deliberately produces *data*, not runnable test scripts.  The generated
specifications are validated by the Backend Core team's Static Validation Gate before
the runner can execute them.
"""

from __future__ import annotations

import asyncio
import inspect
import json
import os
from collections.abc import Awaitable, Callable, Mapping
from enum import Enum
from typing import Any, Literal, TypeVar
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.prompts.ai_generation import generation_prompt, repair_prompt


class TestType(str, Enum):
    POSITIVE = "positive"
    NEGATIVE = "negative"
    BOUNDARY = "boundary"


class Prerequisite(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: str
    extract: dict[str, str] = Field(default_factory=dict)


class RequestSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    method: str
    path: str
    headers: dict[str, str] = Field(default_factory=dict)
    params: dict[str, Any] = Field(default_factory=dict)
    body: dict[str, Any] = Field(default_factory=dict)


class BusinessCheck(BaseModel):
    model_config = ConfigDict(extra="forbid")

    method: str
    path: str
    expected_status: int


class Assertions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_status: int = Field(ge=100, le=599)
    schema_check: bool = True
    business_check: BusinessCheck | None = None


class Teardown(BaseModel):
    model_config = ConfigDict(extra="forbid")

    method: str
    path: str
    headers: dict[str, str] = Field(default_factory=dict)


class DeclarativeTestSpec(BaseModel):
    """Contract consumed by the validator and the deterministic HTTP runner."""

    model_config = ConfigDict(extra="forbid")

    test_id: str
    endpoint_id: str
    field_path: str
    rule_hash: str
    test_type: TestType
    title: str
    prerequisites: list[Prerequisite] = Field(default_factory=list)
    request: RequestSpec
    extract_vars: dict[str, str] = Field(default_factory=dict)
    assertions: Assertions
    teardown: Teardown | None = None
    validation_status: Literal["Valid", "Warning", "Invalid Schema"] = "Warning"
    validation_errors: list[Any] = Field(default_factory=list)


class GeneratedTestBatch(BaseModel):
    """Gemini structured-output envelope, enforcing all three test categories."""

    model_config = ConfigDict(extra="forbid")

    test_cases: list[DeclarativeTestSpec] = Field(min_length=3, max_length=3)


class AIGenerationError(RuntimeError):
    """Raised when Gemini cannot return a contract-compliant response."""


ValidationCallback = Callable[[DeclarativeTestSpec], Any | Awaitable[Any]]
T = TypeVar("T", bound=BaseModel)


class HybridTestGenerator:
    """Combine deterministic skeletons, Gemini Structured Outputs and auto-healing.

    ``validator`` is intentionally injected because validator.py is owned by the
    Backend Core team. It may be a sync or async callable and may return either a
    mapping/Pydantic object with ``validation_status`` and ``validation_errors``.
    """

    def __init__(
        self,
        *,
        api_key: str | None = None,
        model: str = "gemini-2.5-flash",
        validator: ValidationCallback | None = None,
        max_heal_attempts: int = 2,
        client: Any | None = None,
    ) -> None:
        if max_heal_attempts < 0:
            raise ValueError("max_heal_attempts must be zero or greater")
        self._api_key = api_key or os.getenv("GEMINI_API_KEY")
        self._model = model
        self._validator = validator
        self._max_heal_attempts = max_heal_attempts
        self._client = client

    async def generate(self, endpoint: Mapping[str, Any] | BaseModel) -> list[DeclarativeTestSpec]:
        """Generate and validate one positive, negative and boundary test per endpoint."""
        endpoint_data = self._endpoint_data(endpoint)
        skeletons = self.build_rule_based_skeletons(endpoint_data)
        batch = await self._generate_structured(
            GeneratedTestBatch,
            generation_prompt(endpoint=endpoint_data, skeletons=[s.model_dump(mode="json") for s in skeletons]),
        )
        cases = self._lock_contract_fields(batch.test_cases, skeletons)
        return [await self._validate_and_heal(case, endpoint_data) for case in cases]

    def build_rule_based_skeletons(self, endpoint: Mapping[str, Any] | BaseModel) -> list[DeclarativeTestSpec]:
        """Create non-negotiable metadata and routing fields before the AI is called."""
        data = self._endpoint_data(endpoint)
        endpoint_id = self._required_text(data, "endpoint_id")
        path = self._required_text(data, "path")
        method = self._required_text(data, "method").upper()
        rule_hash = self._required_text(data, "rule_hash")
        target = self._target_field(data)

        return [
            DeclarativeTestSpec(
                test_id=f"tc_{uuid4().hex}", endpoint_id=endpoint_id,
                field_path=target, rule_hash=rule_hash, test_type=test_type,
                title=f"{test_type.value.title()} test for {method} {path}",
                request=RequestSpec(method=method, path=path),
                assertions=Assertions(expected_status=200),
            )
            for test_type in TestType
        ]

    async def _validate_and_heal(self, spec: DeclarativeTestSpec, endpoint: dict[str, Any]) -> DeclarativeTestSpec:
        if self._validator is None:
            return spec

        current = spec
        for attempt in range(self._max_heal_attempts + 1):
            status, errors = await self._run_validator(current)
            current = current.model_copy(update={"validation_status": status, "validation_errors": errors})
            if status != "Invalid Schema":
                return current
            if attempt == self._max_heal_attempts:
                return current

            repaired = await self._generate_structured(
                DeclarativeTestSpec,
                repair_prompt(
                    endpoint=endpoint,
                    previous_spec=current.model_dump(mode="json"),
                    validation_errors=errors,
                ),
            )
            current = self._lock_contract_fields([repaired], [current])[0]

        return current  # Defensive: loop always returns.

    async def _run_validator(self, spec: DeclarativeTestSpec) -> tuple[str, list[Any]]:
        result = self._validator(spec)  # type: ignore[misc]
        if inspect.isawaitable(result):
            result = await result
        data = self._as_dict(result)
        status = str(data.get("validation_status", data.get("status", "Warning")))
        errors = data.get("validation_errors", data.get("errors", [])) or []
        if not isinstance(errors, list):
            errors = [errors]
        if status not in {"Valid", "Warning", "Invalid Schema"}:
            status = "Invalid Schema" if errors else "Warning"
        return status, errors

    async def _generate_structured(self, schema: type[T], prompt: str) -> T:
        """Call google-genai off the event loop and parse its Pydantic output."""
        return await asyncio.to_thread(self._generate_structured_sync, schema, prompt)

    def _generate_structured_sync(self, schema: type[T], prompt: str) -> T:
        try:
            from google import genai
            from google.genai import types
        except ImportError as exc:  # Keeps imports/test doubles usable without the SDK.
            raise AIGenerationError("google-genai is required; install backend/app/requirements.txt") from exc

        if self._client is None:
            if not self._api_key:
                raise AIGenerationError("GEMINI_API_KEY is not configured")
            self._client = genai.Client(api_key=self._api_key)

        try:
            response = self._client.models.generate_content(
                model=self._model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=schema,
                    temperature=0.2,
                ),
            )
            parsed = getattr(response, "parsed", None)
            if isinstance(parsed, schema):
                return parsed
            if isinstance(parsed, BaseModel):
                return schema.model_validate(parsed.model_dump())
            if parsed is not None:
                return schema.model_validate(parsed)
            return schema.model_validate_json(response.text)
        except (ValidationError, ValueError, TypeError, json.JSONDecodeError) as exc:
            raise AIGenerationError("Gemini returned JSON that violates the DeclarativeTestSpec contract") from exc
        except Exception as exc:
            raise AIGenerationError(f"Gemini generation failed: {exc}") from exc

    @staticmethod
    def _lock_contract_fields(
        generated: list[DeclarativeTestSpec], skeletons: list[DeclarativeTestSpec]
    ) -> list[DeclarativeTestSpec]:
        """Prevent an LLM response from changing Swagger-linked identity/routing data."""
        expected = {item.test_type: item for item in skeletons}
        actual = {item.test_type: item for item in generated}
        if set(actual) != set(expected):
            raise AIGenerationError("Gemini must return exactly positive, negative and boundary test cases")

        locked: list[DeclarativeTestSpec] = []
        for test_type in (kind for kind in TestType if kind in expected):
            item, base = actual[test_type], expected[test_type]
            locked.append(item.model_copy(update={
                "test_id": base.test_id,
                "endpoint_id": base.endpoint_id,
                "field_path": base.field_path,
                "rule_hash": base.rule_hash,
                "test_type": base.test_type,
                "request": item.request.model_copy(update={"method": base.request.method, "path": base.request.path}),
            }))
        return locked

    @staticmethod
    def _endpoint_data(endpoint: Mapping[str, Any] | BaseModel) -> dict[str, Any]:
        data = endpoint.model_dump(mode="json") if isinstance(endpoint, BaseModel) else dict(endpoint)
        for key in ("endpoint_id", "path", "method", "rule_hash"):
            if not data.get(key):
                raise ValueError(f"EndpointSpec is missing required field: {key}")
        return data

    @staticmethod
    def _required_text(data: Mapping[str, Any], key: str) -> str:
        value = data.get(key)
        if not isinstance(value, str) or not value.strip():
            raise ValueError(f"EndpointSpec.{key} must be a non-empty string")
        return value

    @staticmethod
    def _target_field(endpoint: Mapping[str, Any]) -> str:
        required = endpoint.get("required_fields") or []
        if isinstance(required, list) and required and isinstance(required[0], str):
            return f"body.{required[0]}"
        rules = endpoint.get("rules") or endpoint.get("rules_json") or {}
        if isinstance(rules, Mapping) and rules:
            return f"body.{next(iter(rules))}"
        return "body"

    @staticmethod
    def _as_dict(value: Any) -> dict[str, Any]:
        if isinstance(value, BaseModel):
            return value.model_dump(mode="json")
        if isinstance(value, Mapping):
            return dict(value)
        return {
            "validation_status": getattr(value, "validation_status", getattr(value, "status", "Warning")),
            "validation_errors": getattr(value, "validation_errors", getattr(value, "errors", [])),
        }
