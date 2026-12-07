# arquivo: api/main.py
# Ponto de entrada da aplicao FastAPI.
# Inicializa o banco de dados via lifespan e registra todos os routers.
#
# Comando de start:
#   Desenvolvimento: uvicorn api.main:app --reload
#   Produo (Render): uvicorn api.main:app --host 0.0.0.0 --port $PORT

import hmac
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from api.limiter import limiter

from api import database
from api.config import (
    TURSO_URL,
    TURSO_TOKEN,
    IS_PRODUCTION,
    NODE_NAME,
    EDGE_PROXY_SECRET,
    REQUIRE_EDGE_PROXY_SECRET,
)
from api.routers import auth, usuario, equipe, musicas, transpor, categorias, admin, escalas_config, roboto_config, upload, planejamento, excel_import


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Gerencia o ciclo de vida da aplicao: abre e fecha a conexo com o banco."""
    # STARTUP: inicializa o cliente Turso singleton e roda as migrations
    await database.init_db(url=TURSO_URL, auth_token=TURSO_TOKEN)
    await database.run_migrations()
    print(" Banco de dados inicializado e migrations executadas.")
    yield
    # SHUTDOWN: fecha o cliente singleton
    await database.close_db()
    print(" Conexo com o banco de dados encerrada.")


# --- Criao do App ---
app = FastAPI(
    title="LeviHub API",
    description="API de gesto de louvor: transpositor, escalas, repertrio e equipe.",
    version="2.0.0",
    lifespan=lifespan,
)

@app.api_route("/ping", methods=["GET", "HEAD"], tags=["Health"])
def ping():
    """Rota de healthcheck (Orange Pi / Render / Cloudflare Worker)."""
    return {"status": "ok", "node": NODE_NAME}

# --- Rate Limiting ---
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

_NO_STORE_PREFIXES = ("/auth/", "/usuario/", "/admin/", "/equipe", "/escala/", "/planejamento/")


@app.middleware("http")
async def edge_guard_and_security_headers(request: Request, call_next):
    """
    1. Se REQUIRE_EDGE_PROXY_SECRET=true e EDGE_PROXY_SECRET estiver definido,
       exige X-Edge-Secret válido nas rotas de negócio (protege o Funnel contra acesso direto).
    2. Aplica headers defensivos padrão (nosniff, DENY, Referrer-Policy, HSTS, Cache-Control: no-store).
    """
    if (
        REQUIRE_EDGE_PROXY_SECRET
        and EDGE_PROXY_SECRET
        and request.method != "OPTIONS"
        and request.url.path != "/ping"
    ):
        provided = request.headers.get("x-edge-secret", "")
        if not provided or not hmac.compare_digest(provided, EDGE_PROXY_SECRET):
            return JSONResponse(
                status_code=403,
                content={"detail": "Acesso direto não autorizado."},
            )

    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    if IS_PRODUCTION:
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    if request.url.path.startswith(_NO_STORE_PREFIXES):
        response.headers["Cache-Control"] = "no-store"
    return response


# --- CORS (registrado APÓS o middleware acima para envolver inclusive respostas 403/429) ---
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in [
        "http://localhost:5173",          # Desenvolvimento local
        "http://localhost:5174",          # Desenvolvimento local (alternativa)
        "http://127.0.0.1:5173",          # Desenvolvimento local (IP)
        "https://levihub.vercel.app",     # Produção (Vercel)
        os.getenv("FRONTEND_URL", ""),
    ]
    if origin and origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-LeviHub-Origin"],
)

# --- Registro dos Routers ---
app.include_router(auth.router)
app.include_router(usuario.router)
app.include_router(equipe.router)
app.include_router(musicas.router)
app.include_router(transpor.router)
app.include_router(categorias.router)
app.include_router(admin.router)
app.include_router(escalas_config.router)
app.include_router(roboto_config.router)
app.include_router(upload.router)
app.include_router(planejamento.router)
app.include_router(excel_import.router)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("api.main:app", host="0.0.0.0", port=8000, reload=True)
