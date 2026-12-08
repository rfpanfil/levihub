#!/usr/bin/env bash
set -euo pipefail

# Cria ou atualiza /home/orangepi/apps/levihub/.env com permissão 600 (sem editar no nano).
# Jamais imprime segredos na saída (exceto o EDGE_PROXY_SECRET recém-gerado para colar no Cloudflare).

APP_DIR="/home/orangepi/apps/levihub"
ENV_FILE="${APP_DIR}/.env"

if [[ "$(id -un)" != "orangepi" ]]; then
  echo "Execute este script como usuário orangepi (sem sudo)." >&2
  exit 1
fi

mkdir -p "${APP_DIR}"

# Carrega valores existentes se já houver .env (para permitir atualização incremental)
if [[ -f "${ENV_FILE}" ]]; then
  echo "Arquivo ${ENV_FILE} encontrado. Pressione ENTER para manter o valor atual de qualquer campo."
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

prompt_var() {
  local var_name="$1"
  local label="$2"
  local secret="${3:-0}"
  local required="${4:-0}"
  local current_val="${!var_name:-}"
  local input_val=""

  while true; do
    if [[ -n "${current_val}" ]]; then
      if [[ "${secret}" == "1" ]]; then
        read -r -s -p "${label} [já definido — ENTER mantém]: " input_val
        echo ""
      else
        read -r -p "${label} [${current_val}]: " input_val
      fi
    else
      if [[ "${secret}" == "1" ]]; then
        read -r -s -p "${label}: " input_val
        echo ""
      else
        read -r -p "${label}: " input_val
      fi
    fi

    if [[ -n "${input_val}" ]]; then
      printf -v "${var_name}" '%s' "${input_val}"
      break
    elif [[ -n "${current_val}" ]]; then
      break
    elif [[ "${required}" == "1" ]]; then
      echo "  Campo obrigatório. Informe um valor."
    else
      printf -v "${var_name}" '%s' ""
      break
    fi
  done
}

echo "=== Configuração segura do .env do LeviHub no Orange Pi RV ==="
echo "Use EXATAMENTE o mesmo TURSO_DATABASE_URL, TURSO_AUTH_TOKEN e SECRET_KEY do Render!"
echo ""

prompt_var TURSO_DATABASE_URL "TURSO_DATABASE_URL (ex.: libsql://...)" 0 1
prompt_var TURSO_AUTH_TOKEN "TURSO_AUTH_TOKEN" 1 1
prompt_var SECRET_KEY "SECRET_KEY (EXATAMENTE a mesma do Render)" 1 1
prompt_var GOOGLE_SCRIPT_EMAIL_URL "GOOGLE_SCRIPT_EMAIL_URL (opcional)" 0 0
prompt_var RESEND_API_KEY "RESEND_API_KEY (opcional)" 1 0
prompt_var SMTP_EMAIL "SMTP_EMAIL (opcional)" 0 0
prompt_var SMTP_PASSWORD "SMTP_PASSWORD (opcional)" 1 0
prompt_var CLOUDINARY_CLOUD_NAME "CLOUDINARY_CLOUD_NAME (opcional)" 0 0
prompt_var CLOUDINARY_API_KEY "CLOUDINARY_API_KEY (opcional)" 1 0
prompt_var CLOUDINARY_API_SECRET "CLOUDINARY_API_SECRET (opcional)" 1 0
prompt_var GOOGLE_CREDENTIALS "GOOGLE_CREDENTIALS JSON em 1 linha (opcional)" 1 0

NEW_EDGE_SECRET_GENERATED=0
if [[ -z "${EDGE_PROXY_SECRET:-}" ]]; then
  EDGE_PROXY_SECRET="$(openssl rand -hex 32)"
  NEW_EDGE_SECRET_GENERATED=1
fi

export \
  EDGE_PROXY_SECRET \
  TURSO_DATABASE_URL \
  TURSO_AUTH_TOKEN \
  SECRET_KEY \
  GOOGLE_SCRIPT_EMAIL_URL \
  RESEND_API_KEY \
  SMTP_EMAIL \
  SMTP_PASSWORD \
  CLOUDINARY_CLOUD_NAME \
  CLOUDINARY_API_KEY \
  CLOUDINARY_API_SECRET \
  GOOGLE_CREDENTIALS

umask 077
python3 - "${ENV_FILE}" <<'PY'
import os, sys

env_path = sys.argv[1]
keys = [
    ("ENVIRONMENT", "production"),
    ("NODE_NAME", "orangepi"),
    ("FRONTEND_URL", "https://levihub.vercel.app"),
    ("REQUIRE_EDGE_PROXY_SECRET", "true"),
    ("EDGE_PROXY_SECRET", os.environ.get("EDGE_PROXY_SECRET", "")),
    ("TURSO_DATABASE_URL", os.environ.get("TURSO_DATABASE_URL", "")),
    ("TURSO_AUTH_TOKEN", os.environ.get("TURSO_AUTH_TOKEN", "")),
    ("SECRET_KEY", os.environ.get("SECRET_KEY", "")),
    ("GOOGLE_SCRIPT_EMAIL_URL", os.environ.get("GOOGLE_SCRIPT_EMAIL_URL", "")),
    ("RESEND_API_KEY", os.environ.get("RESEND_API_KEY", "")),
    ("SMTP_EMAIL", os.environ.get("SMTP_EMAIL", "")),
    ("SMTP_PASSWORD", os.environ.get("SMTP_PASSWORD", "")),
    ("CLOUDINARY_CLOUD_NAME", os.environ.get("CLOUDINARY_CLOUD_NAME", "")),
    ("CLOUDINARY_API_KEY", os.environ.get("CLOUDINARY_API_KEY", "")),
    ("CLOUDINARY_API_SECRET", os.environ.get("CLOUDINARY_API_SECRET", "")),
    ("GOOGLE_CREDENTIALS", os.environ.get("GOOGLE_CREDENTIALS", "")),
]

def quote_env(v: str) -> str:
    escaped = v.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")
    return f'"{escaped}"'

with open(env_path, "w", encoding="utf-8") as f:
    for k, v in keys:
        if v:
            f.write(f"{k}={quote_env(v)}\n")
PY

chmod 600 "${ENV_FILE}"
echo ""
echo "✅ ${ENV_FILE} salvo com permissão 600."
if [[ "${NEW_EDGE_SECRET_GENERATED}" == "1" ]]; then
  echo ""
  echo "🔐 EDGE_PROXY_SECRET gerado automaticamente (salve como Secret no Cloudflare Worker):"
  echo "   ${EDGE_PROXY_SECRET}"
fi
echo ""
echo "Reiniciando levihub-api.service (se já instalado)..."
if systemctl list-unit-files | grep -q "^levihub-api.service"; then
  sudo systemctl restart levihub-api.service
  sleep 2
  curl -fsS http://127.0.0.1:8001/ping && echo ""
fi
