/**
 * Cloudflare Worker — Servidor Unificado + Failover Automático (LeviHub)
 * URL principal: https://levihub.rfpanfil.workers.dev
 *
 * Arquitetura:
 *   1. PRIMÁRIO (24/7): Orange Pi RV (Tailscale Funnel :8443) serve TANTO o Frontend (PWA)
 *      QUANTO a API FastAPI sob a mesma origem (zero CORS, cookies 100% first-party).
 *   2. BACKUP AUTOMÁTICO (quando o Orange Pi estiver offline / indisponível):
 *      - Rotas de API (/ping, /auth, /usuario, /equipe, /funcoes, /musicas, /categorias,
 *        /escala, /planejamento, /roboto, /admin, /upload, /excel, /transpose-*)
 *        → alternam automaticamente para o Render (https://levihub-api.onrender.com).
 *      - Rotas de Frontend/PWA (/, /assets/*, /sw.js, /manifest.webmanifest, ícones, etc.)
 *        → alternam automaticamente para a Vercel (https://levihub.vercel.app),
 *          sem encaminhar cookies de sessão nem segredos para o CDN estático.
 *
 * Variáveis / Secrets no painel do Cloudflare Worker:
 *   - EDGE_PROXY_SECRET (Secret): mesmo EDGE_PROXY_SECRET salvo no .env do Orange Pi
 *   - PRIMARY_ORIGIN (Text, opcional): https://orangepirv.tailffa44a.ts.net:8443
 *   - BACKUP_API_ORIGIN (Text, opcional): https://levihub-api.onrender.com
 *   - BACKUP_FRONTEND_ORIGIN (Text, opcional): https://levihub.vercel.app
 */

const DEFAULT_PRIMARY_ORIGIN = 'https://orangepirv.tailffa44a.ts.net:8443';
const DEFAULT_BACKUP_API_ORIGIN = 'https://levihub-api.onrender.com';
const DEFAULT_BACKUP_FRONTEND_ORIGIN = 'https://levihub.vercel.app';

const STANDARD_PRIMARY_TIMEOUT_MS = 6000;
const HEAVY_PRIMARY_TIMEOUT_MS = 20000;

const GATEWAY_OFFLINE_STATUSES = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const EXACT_API_SEGMENTS = new Set([
  'ping',
  'auth',
  'usuario',
  'equipe',
  'funcoes',
  'musicas',
  'categorias',
  'escala',
  'planejamento',
  'roboto',
  'admin',
  'upload',
  'excel',
  'docs',
  'openapi.json',
  'redoc',
]);

function isApiRoute(pathname) {
  const firstSeg = pathname.replace(/^\/+/, '').split('/')[0] || '';
  if (!firstSeg) return false;
  return EXACT_API_SEGMENTS.has(firstSeg) || firstSeg.startsWith('transpose-');
}

function isHeavyRoute(pathname) {
  return pathname.startsWith('/upload') || pathname.startsWith('/excel/');
}

function buildUpstreamHeaders(incomingRequest, env, { includeEdgeSecret, stripCookies = false }) {
  const headers = new Headers(incomingRequest.headers);
  // Remove hop-by-hop headers e deixa o runtime definir o Host do upstream correto
  headers.delete('host');
  headers.delete('cf-ray');
  headers.delete('cf-visitor');
  headers.delete('cf-worker');
  headers.delete('x-edge-secret');

  if (stripCookies) {
    headers.delete('cookie');
    headers.delete('authorization');
  }

  const clientIp = incomingRequest.headers.get('cf-connecting-ip') || '';
  if (clientIp && !stripCookies) {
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
    const apiReq = isApiRoute(incomingUrl.pathname);

    // Bufferiza o corpo uma única vez para permitir failover seguro caso o primário esteja fora
    const bodyBuffer = hasBody ? await request.arrayBuffer() : null;

    const primaryBase = (env.PRIMARY_ORIGIN || DEFAULT_PRIMARY_ORIGIN).replace(/\/+$/, '');
    const backupApiBase = (env.BACKUP_API_ORIGIN || env.BACKUP_ORIGIN || DEFAULT_BACKUP_API_ORIGIN).replace(/\/+$/, '');
    const backupFrontendBase = (env.BACKUP_FRONTEND_ORIGIN || DEFAULT_BACKUP_FRONTEND_ORIGIN).replace(/\/+$/, '');

    const suffix = `${incomingUrl.pathname}${incomingUrl.search}`;
    const primaryUrl = `${primaryBase}${suffix}`;
    const backupUrl = `${apiReq ? backupApiBase : backupFrontendBase}${suffix}`;
    const backupTag = apiReq ? 'render-failover' : 'vercel-failover';

    const timeoutMs = isHeavyRoute(incomingUrl.pathname)
      ? HEAVY_PRIMARY_TIMEOUT_MS
      : STANDARD_PRIMARY_TIMEOUT_MS;

    // 1. Tenta o Orange Pi RV (primário — serve tanto o Frontend quanto a API)
    let shouldFailover = false;
    try {
      const primaryResp = await fetchWithTimeout(
        primaryUrl,
        {
          method,
          headers: buildUpstreamHeaders(request, env, { includeEdgeSecret: true }),
          body: bodyBuffer ? bodyBuffer.slice(0) : undefined,
        },
        timeoutMs
      );

      // Failover quando o gateway/túnel indica Orange Pi offline (502/503/504/52x),
      // 500 em métodos idempotentes (GET/HEAD/OPTIONS),
      // ou 404 em rota de Frontend (ex.: asset ainda sincronizando → cai para a Vercel).
      // Jamais faz failover em 4xx de rotas de API (400/401/403/404/422/429 são respostas legítimas!).
      if (
        GATEWAY_OFFLINE_STATUSES.has(primaryResp.status) ||
        (primaryResp.status >= 500 && IDEMPOTENT_METHODS.has(method)) ||
        (!apiReq && primaryResp.status === 404)
      ) {
        shouldFailover = true;
      } else {
        return decorateResponse(primaryResp, 'orangepi');
      }
    } catch {
      // Falha de conexão, DNS, TLS ou timeout → Orange Pi indisponível
      shouldFailover = true;
    }

    // 2. Backup automático: Render (API) ou Vercel (Frontend)
    if (shouldFailover) {
      try {
        const backupResp = await fetch(backupUrl, {
          method,
          headers: buildUpstreamHeaders(request, env, {
            includeEdgeSecret: false,
            stripCookies: !apiReq,
          }),
          body: bodyBuffer ? bodyBuffer.slice(0) : undefined,
          redirect: 'manual',
        });
        return decorateResponse(backupResp, backupTag);
      } catch {
        return new Response(
          JSON.stringify({
            detail: 'Serviço temporariamente indisponível (Orange Pi e backup offline).',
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
