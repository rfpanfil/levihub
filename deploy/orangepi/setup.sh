#!/usr/bin/env bash
set -euo pipefail

# Provisiona a API do LeviHub no Orange Pi RV (riscv64) na porta local 8001 + Tailscale Funnel :8443.
# GARANTIA: NÃO toca em estudo-biblico.service, porta 8000 nem rota / (porta 443) do Funnel!

APP_DIR="/home/orangepi/apps/levihub"
APP_USER="orangepi"
LOCAL_PORT="8001"
FUNNEL_HTTPS_PORT="8443"
SERVICE_NAME="levihub-api.service"

if [[ "$(id -un)" != "${APP_USER}" ]]; then
  echo "Execute como usuário ${APP_USER} (o script chama sudo apenas onde necessário)." >&2
  exit 1
fi

echo "=== 1/6 Verificando segurança de portas (sem conflitar com porta 8000) ==="
if ss -tlnp | grep -qE ":${LOCAL_PORT}\b"; then
  if ! systemctl is-active --quiet "${SERVICE_NAME}" 2>/dev/null; then
    echo "ERRO: A porta ${LOCAL_PORT} já está em uso por outro processo! Abortando." >&2
    ss -tlnp | grep -E ":${LOCAL_PORT}\b"
    exit 1
  fi
fi

echo "=== 2/6 Instalando pacotes Python nativos pré-compilados para riscv64 via apt ==="
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends \
  python3-venv \
  python3-pip \
  python3-pandas \
  python3-numpy \
  python3-openpyxl \
  python3-lxml \
  python3-docx \
  python3-cryptography \
  python3-cffi \
  python3-bcrypt \
  python3-pydantic \
  python3-aiohttp \
  openssl \
  curl

echo "=== 3/6 Criando venv com --system-site-packages e instalando deps pure-Python ==="
if [[ ! -d "${APP_DIR}/venv" ]]; then
  /usr/bin/python3 -m venv --system-site-packages "${APP_DIR}/venv"
fi

# Trava as versões dos pacotes nativos instalados via apt para impedir o pip de compilar C/Rust!
CONSTRAINTS_TMP="$(mktemp /tmp/levihub-sys-constraints.XXXXXX.txt)"
trap 'rm -f "${CONSTRAINTS_TMP}"' EXIT
/usr/bin/python3 - <<'PY' > "${CONSTRAINTS_TMP}"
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

echo "Pacotes nativos travados do sistema (apt):"
cat "${CONSTRAINTS_TMP}"

"${APP_DIR}/venv/bin/pip" install --prefer-binary \
  -c "${CONSTRAINTS_TMP}" \
  -r "${APP_DIR}/deploy/orangepi/requirements-riscv64.txt"

echo "=== 4/6 Testando importação da aplicação FastAPI ==="
(
  cd "${APP_DIR}"
  ENVIRONMENT=development "${APP_DIR}/venv/bin/python" -c "import api.main; print('✅ Importação api.main OK!')"
)

echo "=== 5/6 Instalando serviços systemd (API + Frontend dist + Auto-update a cada 5 min) ==="
chmod +x "${APP_DIR}/deploy/orangepi/autoupdate.sh" "${APP_DIR}/deploy/orangepi/create_env.sh" "${APP_DIR}/deploy/orangepi/sync_frontend.sh"
bash "${APP_DIR}/deploy/orangepi/sync_frontend.sh" || true

sudo tee "/etc/systemd/system/${SERVICE_NAME}" >/dev/null <<EOF
[Unit]
Description=LeviHub FastAPI Backend (Orange Pi RV Primary)
After=network-online.target tailscaled.service
Wants=network-online.target

[Service]
Type=simple
User=${APP_USER}
Group=${APP_USER}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
ExecStart=${APP_DIR}/venv/bin/uvicorn api.main:app --host 127.0.0.1 --port ${LOCAL_PORT} --workers 1 --proxy-headers --forwarded-allow-ips=127.0.0.1
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

sudo tee /etc/systemd/system/levihub-autoupdate.service >/dev/null <<EOF
[Unit]
Description=LeviHub Git Auto-Update Check
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=${APP_DIR}/deploy/orangepi/autoupdate.sh
EOF

sudo tee /etc/systemd/system/levihub-autoupdate.timer >/dev/null <<EOF
[Unit]
Description=Run LeviHub Git Auto-Update every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
Persistent=true

[Install]
WantedBy=timers.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now levihub-autoupdate.timer

if [[ -f "${APP_DIR}/.env" ]]; then
  sudo systemctl enable --now "${SERVICE_NAME}"
  sleep 2
  echo "Healthcheck local:"
  curl -fsS "http://127.0.0.1:${LOCAL_PORT}/ping" && echo ""
else
  sudo systemctl enable "${SERVICE_NAME}"
  echo "⚠️  ${APP_DIR}/.env ainda não existe. Rode agora: bash ${APP_DIR}/deploy/orangepi/create_env.sh"
fi

echo "=== 6/6 Publicando no Tailscale Funnel na porta HTTPS ${FUNNEL_HTTPS_PORT} (sem tocar na porta 443 / 8000!) ==="
sudo tailscale funnel --bg --https="${FUNNEL_HTTPS_PORT}" "http://127.0.0.1:${LOCAL_PORT}"

echo ""
echo "=== Verificação final do Tailscale Funnel ==="
tailscale funnel status
echo ""
echo "✅ Setup concluído! estudo-biblico.service (porta 8000 / Funnel 443) não foi alterado."
