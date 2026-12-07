# arquivo: api/limiter.py
import hmac
from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address

from api.config import EDGE_PROXY_SECRET


def get_client_ip(request: Request) -> str:
    """
    Extrai o IP real do cliente com segurança atrás de Cloudflare Worker / Tailscale Funnel / Render.
    - Só confia em CF-Connecting-IP quando X-Edge-Secret coincide (tempo constante) com EDGE_PROXY_SECRET.
    - Quando atrás de proxy local (127.0.0.1 / ::1), usa o primeiro IP de X-Forwarded-For.
    - Caso contrário, usa get_remote_address padrão.
    """
    if EDGE_PROXY_SECRET:
        provided = request.headers.get("x-edge-secret", "")
        if provided and hmac.compare_digest(provided, EDGE_PROXY_SECRET):
            cf_ip = request.headers.get("cf-connecting-ip", "").strip()
            if cf_ip:
                return cf_ip
            xff = request.headers.get("x-forwarded-for", "").strip()
            if xff:
                return xff.split(",")[0].strip()

    remote = get_remote_address(request)
    if remote in ("127.0.0.1", "::1"):
        xff = request.headers.get("x-forwarded-for", "").strip()
        if xff:
            return xff.split(",")[0].strip()
    return remote


limiter = Limiter(key_func=get_client_ip)
