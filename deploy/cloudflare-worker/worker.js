/**
 * Cloudflare Worker — Failover automático LeviHub API
 * Subdomínio sugerido: levihub-api.rfpanfil.workers.dev
 *
 * Fluxo:
 *   1. Tenta o Orange Pi RV (primário 24/7 via Tailscale Funnel :8443) com timeout curto.
 *   2. Se o Orange Pi estiver offline (erro de rede/timeout ou HTTP 502/503/504/52x),
 *      alterna automaticamente para o Render (backup), preservando cookies, CORS,
 *      método HTTP e corpo da requisição.
 *
 * Variáveis / Secrets recomendadas no painel do Cloudflare Worker:
 *   - PRIMARY_ORIGIN (Text, opcional): https://orangepirv.tailffa44a.ts.net:8443
 *   - BACKUP_ORIGIN  (Text, opcional): https://levihub-api.onrender.com
 *   - EDGE_PROXY_SECRET (Secret): mesmo EDGE_PROXY_SECRET salvo no .env do Orange Pi
 */

const DEFAULT_PRIMARY_ORIGIN = 'https://orangepirv.tailffa44a.ts.net:8443';
const DEFAULT_BACKUP_ORIGIN = 'https://levihub-api.onrender.com';

const STANDARD_PRIMARY_TIMEOUT_MS = 6000;
const HEAVY_PRIMARY_TIMEOUT_MS = 20000;

const GATEWAY_OFFLINE_STATUSES = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isHeavyRoute(pathname) {
  return pathname.startsWith('/upload') || pathname.startsWith('/excel/');
}

function buildUpstreamHeaders(incomingRequest, env, includeEdgeSecret) {
  const headers = new Headers(incomingRequest.headers);
  // Remove hop-by-hop headers e deixa o runtime definir Host do upstream correto
  headers.delete('host');
  headers.delete('cf-ray');
  headers.delete('cf-visitor');
  headers.delete('cf-worker');
  headers.delete('x-edge-secret');

  const clientIp = incomingRequest.headers.get('cf-connecting-ip') || '';
  if (clientIp) {
    headers.set('cf-connecting-ip', clientIp);
    const prevXff = headers.get('x-forwarded-for');
    headers.set('x-forwarded-for', prevXff ? `${clientIp}, ${prevXff}` : clientIp);
  }

  if (includeEdgeSecret && env.EDGE_PROXY_SECRET) {
    headers.set('x-edge-secret', env.EDGE_PROXY_SECRET);
  }

  return headers;
}

function decorateResponse(upstreamResp, originTag) {
  // Clona os headers preservando múltiplos Set-Cookie sem corrompê-los
  const outHeaders = new Headers(upstreamResp.headers);
  outHeaders.set('X-LeviHub-Origin', originTag);

  const existingExpose = outHeaders.get('Access-Control-Expose-Headers') || '';
  if (!existingExpose.toLowerCase().includes('x-levihub-origin')) {
    outHeaders.set(
      'Access-Control-Expose-Headers',
      existingExpose ? `${existingExpose}, X-LeviHub-Origin` : 'X-LeviHub-Origin'
    );
  }

  return new Response(upstreamResp.body, {
    status: upstreamResp.status,
    statusText: upstreamResp.statusText,
    headers: outHeaders,
  });
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal, redirect: 'manual' });
  } finally {
    clearTimeout(timer);
  }
}

export default {
  async fetch(request, env) {
    const incomingUrl = new URL(request.url);
    const method = request.method.toUpperCase();
    const hasBody = method !== 'GET' && method !== 'HEAD';

    // Bufferiza o corpo uma única vez para permitir failover seguro caso o primário esteja fora
    const bodyBuffer = hasBody ? await request.arrayBuffer() : null;

    const primaryBase = (env.PRIMARY_ORIGIN || DEFAULT_PRIMARY_ORIGIN).replace(/\/+$/, '');
    const backupBase = (env.BACKUP_ORIGIN || DEFAULT_BACKUP_ORIGIN).replace(/\/+$/, '');

    const primaryUrl = `${primaryBase}${incomingUrl.pathname}${incomingUrl.search}`;
    const backupUrl = `${backupBase}${incomingUrl.pathname}${incomingUrl.search}`;

    const timeoutMs = isHeavyRoute(incomingUrl.pathname)
      ? HEAVY_PRIMARY_TIMEOUT_MS
      : STANDARD_PRIMARY_TIMEOUT_MS;

    // 1. Tenta o Orange Pi RV (primário)
    let shouldFailover = false;
    try {
      const primaryResp = await fetchWithTimeout(
        primaryUrl,
        {
          method,
          headers: buildUpstreamHeaders(request, env, true),
          body: bodyBuffer ? bodyBuffer.slice(0) : undefined,
        },
        timeoutMs
      );

      // Failover apenas quando o gateway/túnel indica indisponibilidade (502/503/504/52x),
      // ou 500 somente em métodos idempotentes (GET/HEAD/OPTIONS).
      // Jamais faz failover em 2xx/3xx/4xx legítimos!
      if (
        GATEWAY_OFFLINE_STATUSES.has(primaryResp.status) ||
        (primaryResp.status >= 500 && IDEMPOTENT_METHODS.has(method))
      ) {
        shouldFailover = true;
      } else {
        return decorateResponse(primaryResp, 'orangepi');
      }
    } catch {
      // Falha de conexão, DNS, TLS ou timeout → Orange Pi indisponível
      shouldFailover = true;
    }

    // 2. Backup automático: Render (sem timeout curto de 6s para suportar cold-start do free tier)
    if (shouldFailover) {
      try {
        const backupResp = await fetch(backupUrl, {
          method,
          headers: buildUpstreamHeaders(request, env, false),
          body: bodyBuffer ? bodyBuffer.slice(0) : undefined,
          redirect: 'manual',
        });
        return decorateResponse(backupResp, 'render-failover');
      } catch {
        return new Response(
          JSON.stringify({
            detail: 'Serviço temporariamente indisponível (Orange Pi e Render offline).',
          }),
          {
            status: 503,
            headers: {
              'Content-Type': 'application/json',
              'X-LeviHub-Origin': 'none',
            },
          }
        );
      }
    }

    return new Response('Bad Gateway', { status: 502 });
  },
};
