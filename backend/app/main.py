from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import runs, swagger, tests
from app.core.config import settings
from app.db.database import init_db
from app.services.runner import BatchClients
from app.skills import list_skills


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    app.state.batch_clients = BatchClients()
    try:
        yield
    finally:
        await app.state.batch_clients.aclose()


app = FastAPI(
    title="AI-Powered API Testing Platform",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(swagger.router)
app.include_router(tests.router)
app.include_router(runs.router)


@app.get("/")
@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "ai-api-testing-platform",
        "ai_model": settings.GEMINI_MODEL,
        "gemini_keys_count": len(settings.GEMINI_API_KEYS),
    }


@app.get("/api/skills")
def get_ai_skills():
    return {"skills": list_skills()}
