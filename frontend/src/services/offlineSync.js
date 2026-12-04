// arquivo: frontend/src/services/offlineSync.js
// Espelha automaticamente os dados de leitura no IndexedDB com cooldown de 60 min
// para economizar cota no Render e leituras no Turso.
import { apiFetch } from './api';
import { getCachedJson, getLastOfflineSync, setLastOfflineSync } from './offlineCache';

export const OFFLINE_SYNC_COOLDOWN_MS = 60 * 60 * 1000; // 60 minutos

let syncEmAndamento = false;

const safePrefetch = async (endpoint) => {
  try {
    const res = await apiFetch(endpoint);
    if (res.ok) {
      return await res.json().catch(() => null);
    }
  } catch {
    // Silencioso em prefetch de background
  }
  return null;
};

/**
 * Baixa em segundo plano um espelho de leitura para o IndexedDB:
 * - Respeita cooldown de 60 min quando force = false (telas abertas online continuam
 *   buscando dados frescos direto do servidor via Network-First).
 * - Visitantes: baixa apenas o catálogo público global (somente sob demanda ao abrir Levi Roboto ou clicar em sincronizar).
 * - Usuários logados: equipe, funções, repertório (já alimenta o Levi Roboto pessoal sem query duplicada),
 *   categorias, escalas do mês atual e próximo mês, e planejamentos.
 */
export const sincronizarEspelhoOffline = async ({
  isVisitor = false,
  user = null,
  force = false,
} = {}) => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, reason: 'offline' };
  }
  if (syncEmAndamento) return { ok: false, reason: 'busy' };

  const lastSync = getLastOfflineSync();
  if (!force && lastSync && Date.now() - lastSync < OFFLINE_SYNC_COOLDOWN_MS) {
    // Garante que o catálogo global exista caso visitante ou usuário usando banco global ainda não tenha baixado
    const precisaGlobal = isVisitor || !user || user.usar_banco_padrao !== false;
    const globalJaExiste = precisaGlobal
      ? Boolean(await getCachedJson('/musicas/catalogo-offline?escopo=global'))
      : true;
    const pessoalJaExiste =
      !isVisitor && user ? Boolean(await getCachedJson('/musicas/custom')) : true;

    if (globalJaExiste && pessoalJaExiste) {
      return { ok: true, skipped: true, syncedAt: lastSync };
    }
  }

  syncEmAndamento = true;

  try {
    // 1. Baixa catálogo global apenas para visitantes ou usuários com banco padrão ativo (ou sync manual)
    if (isVisitor || !user || user.usar_banco_padrao !== false || force) {
      await safePrefetch('/musicas/catalogo-offline?escopo=global');
    }

    if (!isVisitor && user) {
      // 2. Dados principais da igreja (/musicas/custom já alimenta Repertório, Planejamento e Levi Roboto pessoal!)
      const [, , , , , periodosData] = await Promise.all([
        safePrefetch('/equipe'),
        safePrefetch('/equipe?apenas_ativos=false'),
        safePrefetch('/funcoes'),
        safePrefetch('/musicas/custom'),
        safePrefetch('/categorias'),
        safePrefetch('/planejamento/'),
        safePrefetch('/roboto/contexto'),
      ]);

      // 3. Escalas do mês atual e do próximo mês
      const hoje = new Date();
      const mesesParaEspelhar = [
        { mes: hoje.getMonth(), ano: hoje.getFullYear() },
        {
          mes: (hoje.getMonth() + 1) % 12,
          ano: hoje.getMonth() === 11 ? hoje.getFullYear() + 1 : hoje.getFullYear(),
        },
      ];

      for (const { mes, ano } of mesesParaEspelhar) {
        await Promise.all([
          safePrefetch(`/escala/vagas?mes=${mes}&ano=${ano}`),
          safePrefetch(`/escala/disponibilidades?mes=${mes}&ano=${ano}`),
          safePrefetch(`/escala/regras?mes=${mes}&ano=${ano}`),
          safePrefetch(`/escala/matriz?mes=${mes}&ano=${ano}`),
        ]);
      }

      // 4. Músicas e domingos dos períodos mais recentes de Planejamento
      const periodos = periodosData?.periodos || [];
      for (const periodo of periodos.slice(0, 6)) {
        if (periodo?.id) {
          await safePrefetch(`/planejamento/${periodo.id}/musicas`);
        }
      }
    }

    const now = Date.now();
    setLastOfflineSync(now);
    return { ok: true, syncedAt: now };
  } finally {
    syncEmAndamento = false;
  }
};
