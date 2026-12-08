#!/usr/bin/env bash
set -euo pipefail

# Auto-atualização do LeviHub API no Orange Pi RV (executado pelo systemd timer a cada 5 min).
# Roda git/pip como usuário orangepi e reinicia levihub-api.service somente se houver commit novo.

APP_DIR="/home/orangepi/apps/levihub"
SERVICE_NAME="levihub-api.service"
REQ_FILE="deploy/orangepi/requirements-riscv64.txt"

if [[ ! -d "${APP_DIR}/.git" ]]; then
  echo "[levihub-autoupdate] Repositório não encontrado em ${APP_DIR}" >&2
  exit 1
fi

sudo -u orangepi git -C "${APP_DIR}" config core.fileMode false
sudo -u orangepi git -C "${APP_DIR}" fetch origin main --quiet

LOCAL_SHA="$(sudo -u orangepi git -C "${APP_DIR}" rev-parse HEAD)"
REMOTE_SHA="$(sudo -u orangepi git -C "${APP_DIR}" rev-parse origin/main)"

if [[ "${LOCAL_SHA}" == "${REMOTE_SHA}" ]]; then
  # Mesmo sem commit novo em main, verifica se o GitHub Actions publicou um novo frontend-dist
  if [[ -f "${APP_DIR}/deploy/orangepi/sync_frontend.sh" ]]; then
    chmod +x "${APP_DIR}/deploy/orangepi/sync_frontend.sh"
    bash "${APP_DIR}/deploy/orangepi/sync_frontend.sh" || true
  fi
  exit 0
fi

echo "[levihub-autoupdate] Novo commit detectado: ${LOCAL_SHA:0:7} -> ${REMOTE_SHA:0:7}"

REQ_CHANGED="$(sudo -u orangepi git -C "${APP_DIR}" diff --name-only "${LOCAL_SHA}" "${REMOTE_SHA}" -- "${REQ_FILE}" || true)"

sudo -u orangepi git -C "${APP_DIR}" pull --ff-only origin main

if [[ -f "${APP_DIR}/deploy/orangepi/sync_frontend.sh" ]]; then
  chmod +x "${APP_DIR}/deploy/orangepi/sync_frontend.sh"
  bash "${APP_DIR}/deploy/orangepi/sync_frontend.sh" || true
fi

if [[ -n "${REQ_CHANGED}" ]]; then
  echo "[levihub-autoupdate] ${REQ_FILE} alterado — atualizando dependências pure-Python..."
  CONSTRAINTS_TMP="$(mktemp /tmp/levihub-sys-constraints.XXXXXX.txt)"
  trap 'rm -f "${CONSTRAINTS_TMP}"' EXIT
  sudo -u orangepi /usr/bin/python3 - <<'PY' > "${CONSTRAINTS_TMP}"
import importlib.metadata as md
for pkg in [
    "pandas", "numpy", "openpyxl", "lxml", "python-docx",
    "cryptography", "cffi", "bcrypt", "pydantic", "aiohttp",
    "yarl", "multidict", "frozenlist", "charset-normalizer",
]:
    try:
        print(f"{pkg}=={md.version(pkg)}")
    except md.PackageNotFoundError:
        pass
PY
  chown orangepi:orangepi "${CONSTRAINTS_TMP}"
  sudo -u orangepi "${APP_DIR}/venv/bin/pip" install --quiet --prefer-binary \
    -c "${CONSTRAINTS_TMP}" \
    -r "${APP_DIR}/${REQ_FILE}"
fi

systemctl restart "${SERVICE_NAME}"
echo "[levihub-autoupdate] ${SERVICE_NAME} reiniciado com sucesso (${REMOTE_SHA:0:7})."
