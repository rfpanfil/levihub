// arquivo: frontend/src/services/offlineRoboto.js
// Motor 100% local do Levi Roboto (busca por palavra, artista, categoria e sorteio) usando o espelho em IndexedDB.
import { getCachedJson } from './offlineCache';

const normalize = (s = '') =>
  String(s)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

const bigrams = (str) => {
  const s = normalize(str);
  if (s.length < 2) return [s];
  const out = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
};

const similarity = (a, b) => {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (nb.includes(na) || na.includes(nb)) {
    return Math.min(na.length, nb.length) / Math.max(na.length, nb.length) * 0.95;
  }
  const ba = bigrams(na);
  const bb = bigrams(nb);
  const map = new Map();
  ba.forEach((g) => map.set(g, (map.get(g) || 0) + 1));
  let inter = 0;
  bb.forEach((g) => {
    const c = map.get(g) || 0;
    if (c > 0) {
      inter++;
      map.set(g, c - 1);
    }
  });
  return (2 * inter) / (ba.length + bb.length);
};

const findClosestMatch = (query, candidates, cutoff = 0.55) => {
  let best = null;
  let bestScore = cutoff;
  for (const cand of candidates) {
    const score = similarity(query, cand);
    if (score >= bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
};

const shuffle = (arr) => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

const carregarCatalogoLocal = async () => {
  const userCache = await getCachedJson('/usuario/me');
  const user = userCache?.data;
  const usarGlobal = !user || user.usar_banco_padrao === undefined || Boolean(user.usar_banco_padrao);

  if (usarGlobal) {
    const globalCat =
      (await getCachedJson('/musicas/catalogo-offline?escopo=global')) ||
      (await getCachedJson('/musicas/catalogo-offline'));
    if (globalCat?.data?.musicas) {
      return { isCustom: false, musicas: globalCat.data.musicas };
    }
  }

  const pessoalCat = await getCachedJson('/musicas/catalogo-offline?escopo=pessoal');
  if (pessoalCat?.data?.musicas) {
    return { isCustom: true, musicas: pessoalCat.data.musicas };
  }

  // Fallback para /musicas/custom que já contém todas as músicas pessoais
  const customCache = await getCachedJson('/musicas/custom');
  if (customCache?.data?.musicas) {
    const musicas = customCache.data.musicas.map((m) => ({
      nome_musica: m.nome_musica || '',
      artista: m.artista || '',
      tags: m.tags || '',
      link: m.link || '',
      categorias: Array.isArray(m.categorias)
        ? m.categorias
        : String(m.categoria || '')
            .split(',')
            .map((c) => c.trim())
            .filter(Boolean),
    }));
    return { isCustom: true, musicas };
  }

  // Último fallback: tenta global caso o pessoal não tenha sido sincronizado ainda
  const globalFallback = await getCachedJson('/musicas/catalogo-offline?escopo=global');
  if (globalFallback?.data?.musicas) {
    return { isCustom: false, musicas: globalFallback.data.musicas };
  }

  return null;
};

export const handleOfflineRobotoRequest = async (endpoint) => {
  const url = new URL(endpoint, 'http://levihub.local');
  const path = url.pathname;
  const q = (url.searchParams.get('q') || '').trim();

  const catalogo = await carregarCatalogoLocal();
  if (!catalogo) {
    return {
      error:
        'Catálogo offline ainda não sincronizado neste dispositivo. Conecte-se uma vez à internet para baixar as músicas.',
    };
  }

  const { isCustom, musicas } = catalogo;

  if (path === '/musicas/buscar') {
    const qLower = q.toLowerCase();
    const todasTags = new Set();
    musicas.forEach((m) => {
      String(m.tags || '')
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .forEach((t) => todasTags.add(t));
    });

    const closest = findClosestMatch(qLower, Array.from(todasTags), 0.6) || qLower;
    const closestNorm = normalize(closest);
    const qNorm = normalize(qLower);

    const encontradas = [];
    musicas.forEach((m) => {
      const tagsList = String(m.tags || '')
        .split(',')
        .map((t) => normalize(t))
        .filter(Boolean);
      const nomeNorm = normalize(m.nome_musica);
      if (
        tagsList.includes(closestNorm) ||
        tagsList.some((t) => t.includes(qNorm)) ||
        nomeNorm.includes(closestNorm) ||
        nomeNorm.includes(qNorm)
      ) {
        encontradas.push(m.link ? `${m.nome_musica}: ${m.link}` : m.nome_musica);
      }
    });

    return { closest_word: closest, resultados: shuffle(encontradas).slice(0, 10) };
  }

  if (path === '/musicas/buscar_artista') {
    const qLower = q.toLowerCase();
    const artistas = Array.from(
      new Set(musicas.map((m) => String(m.artista || '').trim().toLowerCase()).filter(Boolean))
    );
    const closest = findClosestMatch(qLower, artistas, 0.5) || qLower;
    const closestNorm = normalize(closest);
    const qNorm = normalize(qLower);

    const encontradas = [];
    musicas.forEach((m) => {
      const artNorm = normalize(m.artista);
      if (artNorm && (artNorm.includes(closestNorm) || artNorm.includes(qNorm))) {
        let str = `${m.nome_musica} (${m.artista})`;
        if (m.link) str += `: ${m.link}`;
        encontradas.push(str);
      }
    });

    return { closest_word: closest, resultados: shuffle(encontradas).slice(0, 10) };
  }

  if (path === '/musicas/buscar_categoria') {
    const qLower = q.toLowerCase();
    const todasCats = Array.from(
      new Set(
        musicas
          .flatMap((m) => m.categorias || [])
          .map((c) => c.trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const closest = findClosestMatch(qLower, todasCats, 0.6) || qLower;
    const closestNorm = normalize(closest);

    const encontradas = [];
    musicas.forEach((m) => {
      const catsNorm = (m.categorias || []).map((c) => normalize(c));
      if (catsNorm.includes(closestNorm)) {
        encontradas.push(m.link ? `${m.nome_musica}: ${m.link}` : m.nome_musica);
      }
    });

    return { closest_word: closest, resultados: shuffle(encontradas).slice(0, 10) };
  }

  if (path === '/musicas/sortear') {
    const sortearPorCat = (catNome) => {
      const alvo = normalize(catNome);
      const pool = musicas.filter((m) => (m.categorias || []).some((c) => normalize(c) === alvo));
      if (pool.length === 0) return null;
      const escolhida = pool[Math.floor(Math.random() * pool.length)];
      return escolhida.link ? `${escolhida.nome_musica}: ${escolhida.link}` : escolhida.nome_musica;
    };

    if (!isCustom) {
      const padroes = [
        'agitadas1', 'agitadas2', 'lentas1', 'lentas2',
        'ceia', 'infantis', 'natal', 'junina', 'casais', 'pascoa', 'missoes',
      ];
      const out = { is_custom: false };
      padroes.forEach((cat) => {
        out[cat] = sortearPorCat(cat) || 'Nenhuma música cadastrada.';
      });
      return out;
    }

    const catsPessoais = Array.from(
      new Set(
        musicas
          .flatMap((m) => m.categorias || [])
          .map((c) => c.trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const sorteio = {};
    catsPessoais.forEach((cat) => {
      const res = sortearPorCat(cat);
      if (res) sorteio[cat] = res;
    });
    return { is_custom: true, sorteio };
  }

  return null;
};
