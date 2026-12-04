// arquivo: frontend/src/services/api.js
import { API_BASE_URL } from './config';
import {
  getCachedJson,
  setCachedJson,
  ensureCacheBelongsToUser,
  clearUserOfflineCache,
} from './offlineCache';
import { handleOfflineRobotoRequest } from './offlineRoboto';

const jsonResponse = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });

const emitOfflineWriteBlocked = (endpoint, method) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('levihub:offline-write-blocked', { detail: { endpoint, method } })
    );
  }
};

const isRobotoSearchEndpoint = (endpoint) =>
  endpoint.startsWith('/musicas/buscar') || endpoint === '/musicas/sortear';

/**
 * Wrapper centralizado para requisições fetch da aplicação.
 *
 * - Envia automaticamente credentials: 'include' (Cookie HttpOnly).
 * - Espelha respostas GET em IndexedDB para modo somente leitura 100% offline.
 * - Responde buscas/sorteios do Levi Roboto localmente quando offline.
 * - Bloqueia escritas (POST/PUT/PATCH/DELETE) offline para evitar conflitos
 *   de sincronização entre membros da igreja, disparando aviso claro na interface.
 */
export const apiFetch = async (endpoint, options = {}) => {
  const url = `${API_BASE_URL}${endpoint}`;
  const method = (options.method || 'GET').toUpperCase();
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;

  const finalOptions = {
    ...options,
    credentials: 'include',
  };

  // --- LEITURAS (GET) ---
  if (method === 'GET') {
    // Levi Roboto (buscas e sorteios): se o catálogo já está no IndexedDB,
    // executa 100% no navegador mesmo online (resposta instantânea + 0 chamadas ao Render/Turso!)
    if (isRobotoSearchEndpoint(endpoint)) {
      const localResult = await handleOfflineRobotoRequest(endpoint);
      if (localResult && !localResult.error) {
        return jsonResponse(localResult, 200, { 'X-LeviHub-Local-Search': '1' });
      }
    }

    if (isOnline) {
      try {
        const res = await fetch(url, finalOptions);
        if (res.ok) {
          const ct = res.headers.get('content-type') || '';
          if (ct.includes('application/json')) {
            res
              .clone()
              .json()
              .then(async (data) => {
                if (endpoint === '/usuario/me' && data && data.id) {
                  await ensureCacheBelongsToUser(data.id);
                }
                if (!data?.error) {
                  await setCachedJson(endpoint, data);
                }
              })
              .catch(() => {});
          }
        }
        return res;
      } catch (networkErr) {
        // Queda de conexão ou API inacessível → cai no espelho offline abaixo
        if (isRobotoSearchEndpoint(endpoint)) {
          const localResult = await handleOfflineRobotoRequest(endpoint);
          if (localResult) {
            return jsonResponse(localResult, 200, { 'X-LeviHub-Offline': '1' });
          }
        }
        const cached = await getCachedJson(endpoint);
        if (cached) {
          return jsonResponse(cached.data, 200, { 'X-LeviHub-Offline': '1' });
        }
        if (endpoint === '/roboto/contexto') {
          return jsonResponse({}, 200, { 'X-LeviHub-Offline': '1' });
        }
        throw networkErr;
      }
    }

    // Totalmente offline (navigator.onLine === false)
    if (isRobotoSearchEndpoint(endpoint)) {
      const localResult = await handleOfflineRobotoRequest(endpoint);
      if (localResult) {
        return jsonResponse(localResult, 200, { 'X-LeviHub-Offline': '1' });
      }
    }
    const cached = await getCachedJson(endpoint);
    if (cached) {
      return jsonResponse(cached.data, 200, { 'X-LeviHub-Offline': '1' });
    }
    if (endpoint === '/roboto/contexto') {
      return jsonResponse({}, 200, { 'X-LeviHub-Offline': '1' });
    }
    return jsonResponse(
      { offline: true, error: 'Sem conexão com a internet e sem cópia local para esta tela.' },
      503,
      { 'X-LeviHub-Offline': '1' }
    );
  }

  // --- ESCRITAS (POST / PUT / PATCH / DELETE) ---
  if (endpoint === '/auth/logout') {
    await clearUserOfflineCache();
    if (!isOnline) return jsonResponse({ message: 'Logout local concluído.' }, 200);
    return fetch(url, finalOptions);
  }

  // Memória da última busca do Levi Roboto pode ser salva localmente sem bloquear o usuário
  if (endpoint === '/roboto/contexto' && !isOnline) {
    try {
      const bodyObj = typeof options.body === 'string' ? JSON.parse(options.body) : {};
      await setCachedJson('/roboto/contexto', bodyObj);
    } catch {}
    return jsonResponse({ message: 'Contexto salvo localmente.', offline: true }, 200);
  }

  if (endpoint.startsWith('/auth/')) {
    if (!isOnline) {
      return jsonResponse(
        { detail: 'Sem conexão com a internet. Conecte-se para entrar ou criar conta.', offline: true },
        503
      );
    }
    return fetch(url, finalOptions);
  }

  // Modo somente leitura offline: impede gravação para garantir ZERO conflitos entre membros!
  if (!isOnline) {
    emitOfflineWriteBlocked(endpoint, method);
    return jsonResponse(
      {
        offline: true,
        error: 'Sem conexão com a internet (modo somente leitura). Conecte-se para salvar alterações.',
      },
      503,
      { 'X-LeviHub-Offline': '1' }
    );
  }

  try {
    const res = await fetch(url, finalOptions);
    // Mantém a preferência usar_banco_padrao sincronizada no cache local ao alternar o cérebro do Levi Roboto
    if (res.ok && endpoint === '/usuario/config' && typeof options.body === 'string') {
      try {
        const patch = JSON.parse(options.body);
        const cachedUser = await getCachedJson('/usuario/me');
        if (cachedUser?.data) {
          await setCachedJson('/usuario/me', { ...cachedUser.data, ...patch });
        }
      } catch {}
    }
    return res;
  } catch {
    emitOfflineWriteBlocked(endpoint, method);
    return jsonResponse(
      {
        offline: true,
        error: 'Sem conexão com a internet (modo somente leitura). Conecte-se para salvar alterações.',
      },
      503,
      { 'X-LeviHub-Offline': '1' }
    );
  }
};
