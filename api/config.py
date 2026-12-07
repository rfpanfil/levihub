# arquivo: api/config.py
# Centraliza todas as variáveis de ambiente e constantes da aplicação.
# Usa python-dotenv se disponível (desenvolvimento local), caso contrário
# lê diretamente do ambiente (produção no Render, onde as vars são injetadas).

import os

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass  # Produção: variáveis já são injetadas pelo ambiente (Render)

# --- Ambiente ---
# Assume produção se ENVIRONMENT for "production", caso contrário é desenvolvimento local.
IS_PRODUCTION: bool = os.getenv("ENVIRONMENT", "development").lower() == "production"
NODE_NAME: str = os.getenv("NODE_NAME", "render" if os.getenv("RENDER") else "cloud").strip()

# --- Banco de Dados (Turso) ---
TURSO_URL: str = os.getenv("TURSO_DATABASE_URL", "")
TURSO_TOKEN: str = os.getenv("TURSO_AUTH_TOKEN", "")

# --- Segurança (JWT e Borda/Proxy) ---
_DEFAULT_DEV_SECRET = "uma_chave_secreta_super_segura_aqui_para_desenvolvimento"
SECRET_KEY: str = os.getenv("SECRET_KEY", _DEFAULT_DEV_SECRET)
ALGORITHM: str = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7  # Token dura 7 dias

# Segredo opcional compartilhado com o Cloudflare Worker (header X-Edge-Secret).
# Quando REQUIRE_EDGE_PROXY_SECRET=true (ex.: no Orange Pi atrás do Tailscale Funnel),
# bloqueia requisições diretas que tentem pular o Cloudflare Worker (exceto /ping e OPTIONS).
EDGE_PROXY_SECRET: str = os.getenv("EDGE_PROXY_SECRET", "").strip()
REQUIRE_EDGE_PROXY_SECRET: bool = (
    os.getenv("REQUIRE_EDGE_PROXY_SECRET", "false").strip().lower() == "true"
)

if IS_PRODUCTION:
    if not TURSO_URL or not TURSO_TOKEN:
        raise RuntimeError(
            "Produção exige TURSO_DATABASE_URL e TURSO_AUTH_TOKEN configurados no ambiente."
        )
    if not SECRET_KEY or SECRET_KEY == _DEFAULT_DEV_SECRET:
        raise RuntimeError(
            "Produção exige SECRET_KEY forte e exclusiva configurada no ambiente."
        )

# --- E-mail (SMTP Gmail / Resend / Google Apps Script Webhook) ---
SMTP_EMAIL: str | None = os.getenv("SMTP_EMAIL")
SMTP_PASSWORD: str | None = os.getenv("SMTP_PASSWORD")
RESEND_API_KEY: str | None = os.getenv("RESEND_API_KEY")
GOOGLE_SCRIPT_EMAIL_URL: str | None = os.getenv("GOOGLE_SCRIPT_EMAIL_URL")

# --- Google Sheets (Sugestões) ---
GOOGLE_CREDENTIALS: str | None = os.getenv("GOOGLE_CREDENTIALS")

# --- Cloudinary ---
CLOUDINARY_CLOUD_NAME: str | None = os.getenv("CLOUDINARY_CLOUD_NAME")
CLOUDINARY_API_KEY: str | None = os.getenv("CLOUDINARY_API_KEY")
CLOUDINARY_API_SECRET: str | None = os.getenv("CLOUDINARY_API_SECRET")
