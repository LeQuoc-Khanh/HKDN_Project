import os
import re
import threading
import time
from dotenv import load_dotenv

load_dotenv()

_COOLDOWN_LOCK = threading.Lock()
_SLOT_COOLDOWN_UNTIL: dict[tuple[int, str], float] = {}
_KEY_RR_COUNTER = 0


def _parse_api_keys(primary: str, extra_raw: str) -> list[str]:
    raw_items: list[str] = []
    if primary:
        raw_items.append(primary)
    if extra_raw:
        raw_items.extend(re.split(r"[,;\r\n]+", extra_raw))

    keys: list[str] = []
    for item in raw_items:
        cleaned = item.strip()
        if not cleaned or "your_gemini" in cleaned.lower():
            continue
        if cleaned not in keys:
            keys.append(cleaned)
    return keys


def mark_slot_cooldown(key_index: int, model_name: str, seconds: float = 90.0) -> None:
    """Temporarily deprioritize a specific (api_key_index, model_name) slot across threads."""
    with _COOLDOWN_LOCK:
        slot = (key_index, model_name)
        _SLOT_COOLDOWN_UNTIL[slot] = max(
            _SLOT_COOLDOWN_UNTIL.get(slot, 0.0),
            time.monotonic() + seconds,
        )


def mark_model_cooldown(model_name: str, seconds: float = 90.0) -> None:
    """Cool down model_name on key index 0 (backward-compatible helper)."""
    mark_slot_cooldown(0, model_name, seconds)


def get_gemini_key_model_slots(
    api_keys: list[str],
    primary_model: str,
    fallbacks: list[str],
) -> list[tuple[int, str, str]]:
    """
    Build (key_index, api_key, model_name) failover order.
    Strategy: MODEL-FIRST across all healthy keys (round-robin start) so we exhaust
    all keys on the smartest model (e.g. gemini-3.8-flash) before downgrading to lighter models.
    """
    global _KEY_RR_COUNTER
    if not api_keys:
        return []

    models = list(dict.fromkeys([primary_model, *fallbacks]))
    n_keys = len(api_keys)
    now = time.monotonic()

    with _COOLDOWN_LOCK:
        start_idx = _KEY_RR_COUNTER % n_keys
        _KEY_RR_COUNTER += 1
        key_order = [(start_idx + offset) % n_keys for offset in range(n_keys)]

        healthy_slots: list[tuple[int, str, str]] = []
        cooled_slots: list[tuple[int, str, str]] = []
        for model_name in models:
            for k_idx in key_order:
                slot = (k_idx, model_name)
                entry = (k_idx, api_keys[k_idx], model_name)
                if _SLOT_COOLDOWN_UNTIL.get(slot, 0.0) <= now:
                    healthy_slots.append(entry)
                else:
                    cooled_slots.append(entry)

    return healthy_slots + cooled_slots


class Settings:
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    GEMINI_API_KEYS: list[str] = _parse_api_keys(
        os.getenv("GEMINI_API_KEY", ""),
        os.getenv("GEMINI_API_KEYS", ""),
    )
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.8-flash")
    GEMINI_FALLBACK_MODELS: list[str] = [
        "gemini-3.8-flash",
        "gemini-3.5-flash",
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
    ]
    GEMINI_TIMEOUT_MS: int = int(os.getenv("GEMINI_TIMEOUT_MS", "25000"))

    @property
    def has_gemini_key(self) -> bool:
        return len(self.GEMINI_API_KEYS) > 0
    DATABASE_URL: str = os.getenv("DATABASE_URL", "sqlite:///./app.db")
    TARGET_BACKEND_V1_URL: str = os.getenv(
        "TARGET_BACKEND_V1_URL", "https://minishop.ivshcm.com"
    )
    SWAGGER_V1_URL: str = os.getenv(
        "SWAGGER_V1_URL", "https://minishop.ivshcm.com/openapi.json"
    )
    TARGET_VERIFY_SSL: bool = os.getenv("TARGET_VERIFY_SSL", "false").lower() == "true"
    CORS_ORIGINS: list[str] = [
        "http://localhost:5173",  # Vite default
        "http://127.0.0.1:5173",
        "http://localhost:3000",
    ]


settings = Settings()