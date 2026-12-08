#!/usr/bin/env bash
set -euo pipefail

# Baixa o bundle compilado da branch `frontend-dist` (gerada no GitHub Actions)
# e atualiza /home/orangepi/apps/levihub/frontend/dist de forma atômica (sem precisar de Node.js no riscv64).

APP_DIR="/home/orangepi/apps/levihub"
DIST_DIR="${APP_DIR}/frontend/dist"
MARKER_FILE="${APP_DIR}/frontend/.dist-sha"

run_as_orangepi() {
  if [[ "$(id -un)" == "orangepi" ]]; then
    "$@"
  else
    sudo -u orangepi "$@"
  fi
}

if ! run_as_orangepi git -C "${APP_DIR}" fetch origin frontend-dist --quiet 2>/dev/null; then
  echo "[levihub-frontend] Branch origin/frontend-dist ainda não disponível — pulando sincronização."
  exit 0
fi

REMOTE_DIST_SHA="$(run_as_orangepi git -C "${APP_DIR}" rev-parse origin/frontend-dist)"
LOCAL_DIST_SHA=""
if [[ -f "${MARKER_FILE}" ]]; then
  LOCAL_DIST_SHA="$(cat "${MARKER_FILE}" 2>/dev/null || true)"
fi

if [[ "${REMOTE_DIST_SHA}" == "${LOCAL_DIST_SHA}" && -f "${DIST_DIR}/index.html" ]]; then
  exit 0
fi

echo "[levihub-frontend] Atualizando frontend/dist (${REMOTE_DIST_SHA:0:7})..."
TMP_DIR="$(run_as_orangepi mktemp -d "${APP_DIR}/frontend/.dist-staging.XXXXXX")"
trap 'rm -rf "${TMP_DIR}"' EXIT

run_as_orangepi bash -c "git -C '${APP_DIR}' archive origin/frontend-dist | tar -x -C '${TMP_DIR}'"

if [[ ! -f "${TMP_DIR}/index.html" ]]; then
  echo "[levihub-frontend] ERRO: index.html não encontrado em origin/frontend-dist." >&2
  exit 1
fi

OLD_DIR="${APP_DIR}/frontend/.dist-old.$$"
if [[ -d "${DIST_DIR}" ]]; then
  run_as_orangepi mv "${DIST_DIR}" "${OLD_DIR}"
fi
run_as_orangepi mv "${TMP_DIR}" "${DIST_DIR}"
rm -rf "${OLD_DIR}" 2>/dev/null || true

run_as_orangepi bash -c "printf '%s\n' '${REMOTE_DIST_SHA}' > '${MARKER_FILE}'"
echo "[levihub-frontend] ✅ frontend/dist atualizado para ${REMOTE_DIST_SHA:0:7}."
