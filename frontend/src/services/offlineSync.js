// arquivo: frontend/src/services/offlineSync.js
// Espelha automaticamente os dados de leitura no IndexedDB enquanto o usuário está online.
import { apiFetch } from './api';
import { setLastOfflineSync } from './offlineCache';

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
 * - Visitantes: catálogo público do Levi Roboto
 * - Usuários logados: perfil, equipe, funções, repertório (com cifras), categorias,
 *   escalas do mês atual e próximo mês, planejamentos e músicas/cultos de cada período.
 */
export const sincronizarEspelhoOffline = async ({ isVisitor = false, user = null } = {}) => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, reason: 'offline' };
  }
  if (syncEmAndamento) return { ok: false, reason: 'busy' };
  syncEmAndamento = true;

  try {
    // 1. Sempre baixa o catálogo público para o Levi Roboto funcionar offline
    await safePrefetch('/musicas/catalogo-offline?escopo=global');

    if (!isVisitor && user) {
      // 2. Dados principais da igreja
      const [, , , , , periodosData] = await Promise.all([
        safePrefetch('/equipe'),
        safePrefetch('/equipe?apenas_ativos=false'),
        safePrefetch('/funcoes'),
        safePrefetch('/musicas/custom'),
        safePrefetch('/categorias'),
        safePrefetch('/planejamento/'),
        safePrefetch('/roboto/contexto'),
        safePrefetch('/musicas/catalogo-offline?escopo=pessoal'),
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
