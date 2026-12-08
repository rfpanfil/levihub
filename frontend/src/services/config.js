/**
 * services/config.js
 * Configuração centralizada da API.
 *
 * Quando o app é aberto diretamente pelo Cloudflare Worker unificado
 * (https://levihub.rfpanfil.workers.dev), usa mesma origem ('') — zero CORS,
 * cookies 100% first-party (inclusive no Safari/iOS) e failover transparente
 * entre Orange Pi (principal) e Vercel + Render (backup).
 *
 * Quando aberto pela URL de backup da Vercel (https://levihub.vercel.app)
 * ou em desenvolvimento local, usa VITE_API_URL ou o Worker por padrão.
 */
const WORKER_ORIGIN = 'https://levihub.rfpanfil.workers.dev';

const isUnifiedWorkerOrigin =
  typeof window !== 'undefined' &&
  window.location.hostname === 'levihub.rfpanfil.workers.dev';

export const API_BASE_URL = isUnifiedWorkerOrigin
  ? ''
  : (import.meta.env.VITE_API_URL || WORKER_ORIGIN);
