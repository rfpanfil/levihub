// arquivo: frontend/src/utils/musicLogic.js
// Motor 100% local de transposição de acordes e cifras (paridade completa com api/routers/transpor.py).

const MAPA_NOTAS = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
  // Enarmonias
  'E#': 5, 'B#': 0, Fb: 4, Cb: 11,
};

const MAPA_VALORES_NOTAS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const EXPLICACAO_NOTAS_TEORICAS = {
  'E#': 'Mi sustenido (E#) é enarmônica de Fá (F).',
  'B#': 'Si sustenido (B#) é enarmônica de Dó (C).',
  Fb: 'Fá bemol (Fb) é enarmônica de Mi (E).',
  Cb: 'Dó bemol (Cb) é enarmônica de Si (B).',
};

const MARKER_WORDS = new Set([
  'intro', 'tom', 'final', 'refrão', 'refrao', 'ponte', 'solo', 'coro',
  'instrumental', 'interlúdio', 'interludio', 'fim', 'vez', 'na', 'no',
  'só', 'so', 'baixo', 'contra', 'para', 'volta', 'batera', 'bateria',
  'ª', 'º', '', '|', ':', ';', '=',
]);

const CHORD_BODY_PATTERN =
  '[A-G](?:##|bb|#|b)?' +
  '(?:m|M|maj|min|dim|aug|sus|add|º|°|\\+)?' +
  '(?:(?:2|3|4|5|6|7|9|11|13)(?!ª|º|x|X)(?:M|maj|\\+|-(?![A-G0-9])|b|#)?(?:sus(?:2|4)?|add(?:2|4|9|11|13)?|dim|aug|º|°|(?:b|#)(?:5|9|11|13))?)?' +
  '(?:/(?:2|4|5|6|7|9|11|13)+(?:b|#|\\+|-|M)?)?' +
  '(?:\\((?:[0-9mM#/+,-\\s]|b(?=[0-9])|add|sus|maj)+\\))*' +
  '(?:/[A-G](?:##|bb|#|b)?)?';

const SINGLE_CHORD_TOKEN_RE = new RegExp(
  '^(?:\\d+[ªºxX]+)?[(\\[]*' + CHORD_BODY_PATTERN + '[)\\]]*(?:\\d+[ªºxX]+)?[)\\]]*$'
);

const PADRAO_ACORDE_RE = new RegExp(
  '(^|[\\s(\\[\\-|:.])(' + CHORD_BODY_PATTERN + ')(?=\\s|$|[()\\[\\]\\-,.;:|]|\\d+ª|\\d+º|\\d+x)',
  'g'
);

export const normalizarNota = (notaStr, explicacoesSet = null) => {
  if (notaStr.endsWith('##')) {
    const base = notaStr.replace('##', '');
    const baseKey = Object.keys(MAPA_NOTAS).find((k) => k.toLowerCase() === base.toLowerCase());
    if (baseKey) {
      const novoValor = (MAPA_NOTAS[baseKey] + 2) % 12;
      const novaNota = MAPA_VALORES_NOTAS[novoValor];
      if (explicacoesSet) explicacoesSet.add(`A nota ${notaStr} é enarmônica de ${novaNota} (Duplo Sustenido).`);
      return novaNota;
    }
  }

  if (notaStr.endsWith('bb')) {
    const base = notaStr.replace('bb', '');
    const baseKey = Object.keys(MAPA_NOTAS).find((k) => k.toLowerCase() === base.toLowerCase());
    if (baseKey) {
      const novoValor = (MAPA_NOTAS[baseKey] - 2 + 12) % 12;
      const novaNota = MAPA_VALORES_NOTAS[novoValor];
      if (explicacoesSet) explicacoesSet.add(`A nota ${notaStr} é enarmônica de ${novaNota} (Duplo Bemol).`);
      return novaNota;
    }
  }

  return notaStr;
};

const transporNotaIndividual = (notaStr, semitons) => {
  const notaKey = Object.keys(MAPA_NOTAS).find((key) => key.toLowerCase() === notaStr.toLowerCase());
  if (!notaKey) return notaStr;

  const valorOriginal = MAPA_NOTAS[notaKey];
  const novoValor = (valorOriginal + semitons) % 12;
  const indiceFinal = novoValor < 0 ? novoValor + 12 : novoValor;
  return MAPA_VALORES_NOTAS[indiceFinal];
};

const isMarkerWord = (w) => {
  const wl = w
    .toLowerCase()
    .replace(/->/g, '')
    .replace(/^[()[\]{}.:=/\\-]+|[()[\]{}.:=/\\-]+$/g, '');
  if (MARKER_WORDS.has(wl)) return true;
  return /^\d+[xXªº°]*$/.test(wl);
};

const isValidChordToken = (word) => {
  if (SINGLE_CHORD_TOKEN_RE.test(word)) return true;

  if (word.includes('(') || word.includes(')') || word.includes('[') || word.includes(']')) {
    const subparts = word.split(/[()[\]]/).filter((p) => p && !isMarkerWord(p));
    if (subparts.length >= 1 && subparts.every((p) => SINGLE_CHORD_TOKEN_RE.test(p))) {
      return true;
    }
  }

  if (word.includes('-')) {
    const stripped = word.replace(/(?:\d+[ªºxX]+)+$/, '').replace(/^[()[\]]+|[()[\]]+$/g, '');
    const parts = stripped.split(/-+(?![^()]*\))/).filter(Boolean);
    if (
      parts.length >= 2 &&
      SINGLE_CHORD_TOKEN_RE.test(parts[0]) &&
      parts.slice(1).every((p) => SINGLE_CHORD_TOKEN_RE.test(p) || /^\d+$/.test(p))
    ) {
      return true;
    }
  }

  return false;
};

// --- FUNÇÃO 1: SEQUÊNCIA DE ACORDES ---
export const calcularSequenciaLocal = (acordes, action, interval) => {
  const semitons = Math.round(interval * 2) * (action === 'Aumentar' ? 1 : -1);
  const explicacoes = new Set();
  const transpostos = [];

  acordes.forEach((acordeOriginal) => {
    const match = acordeOriginal.match(/^([A-G](?:##|bb|#|b)?)(.*)$/i);

    if (!match) {
      transpostos.push(`${acordeOriginal}?`);
      return;
    }

    let [, notaFundamental, resto] = match;
    const notaNormalizada = normalizarNota(notaFundamental, explicacoes);
    if (notaNormalizada !== notaFundamental) {
      notaFundamental = notaNormalizada;
    } else {
      const notaKey = Object.keys(EXPLICACAO_NOTAS_TEORICAS).find(
        (k) => k.toLowerCase() === notaFundamental.toLowerCase()
      );
      if (notaKey) explicacoes.add(EXPLICACAO_NOTAS_TEORICAS[notaKey]);
    }

    const novaFundamental = transporNotaIndividual(notaFundamental, semitons);
    let acordeFinal = '';

    if (resto.includes('/')) {
      const lastSlash = resto.lastIndexOf('/');
      const qualidade = resto.slice(0, lastSlash);
      const possivelBaixo = resto.slice(lastSlash + 1);
      if (/^[A-G](?:##|bb|#|b)?$/i.test(possivelBaixo)) {
        const baixoNorm = normalizarNota(possivelBaixo, explicacoes);
        const novoBaixo = transporNotaIndividual(baixoNorm, semitons);
        acordeFinal = `${novaFundamental}${qualidade}/${novoBaixo}`;
      } else {
        acordeFinal = `${novaFundamental}${resto}`;
      }
    } else {
      acordeFinal = `${novaFundamental}${resto}`;
    }

    transpostos.push(acordeFinal);
  });

  return {
    original_chords: acordes,
    transposed_chords: transpostos,
    explanations: Array.from(explicacoes),
  };
};

// --- FUNÇÃO 2: CIFRA COMPLETA (TEXTO) ---
const isChordLine = (line) => {
  const trimmed = line.trim();
  if (!trimmed) return false;

  const cleanLine = trimmed.replace(/[,.]/g, '');
  const words = cleanLine.split(/\s+/).filter(Boolean);
  if (words.length === 0) return false;

  const validWords = words.filter((w) => !isMarkerWord(w));
  if (validWords.length === 0) return false;

  const chordCount = validWords.filter((w) => isValidChordToken(w)).length;
  return chordCount / validWords.length > 0.5;
};

export const processarCifraCompleta = (texto, action, interval) => {
  const semitons = Math.round(interval * 2) * (action === 'Aumentar' ? 1 : -1);

  const transposePart = (part) => {
    const m = part.match(/^([A-G](?:##|bb|#|b)?)(.*)$/);
    if (!m) return part;
    const [, root, quality] = m;
    const rootTrans = transporNotaIndividual(normalizarNota(root), semitons);
    return `${rootTrans}${quality}`;
  };

  const replacer = (_match, prefixo = '', acorde = '') => {
    if (acorde.includes('/')) {
      const lastSlash = acorde.lastIndexOf('/');
      const base = acorde.slice(0, lastSlash);
      const baixo = acorde.slice(lastSlash + 1);
      return `${prefixo}${transposePart(base)}/${transposePart(baixo)}`;
    }
    return `${prefixo}${transposePart(acorde)}`;
  };

  const processarLinha = (linha) => {
    const partes = linha.split(/(\s{3,}|\t+)/);
    if (partes.length === 1) {
      return isChordLine(linha) ? linha.replace(PADRAO_ACORDE_RE, replacer) : linha;
    }

    return partes
      .map((p) => {
        if (!p || /^\s+$/.test(p)) return p;
        return isChordLine(p) ? p.replace(PADRAO_ACORDE_RE, replacer) : p;
      })
      .join('');
  };

  return texto.split('\n').map(processarLinha).join('\n');
};
