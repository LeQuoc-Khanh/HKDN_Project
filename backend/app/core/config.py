import os
from dotenv import load_dotenv

load_dotenv()


class Settings:
    GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "")
    GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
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