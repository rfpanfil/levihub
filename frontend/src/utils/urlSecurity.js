/**
 * Sanitiza URLs externas antes de usá-las em atributos `href`.
 * Aceita apenas protocolos `http:` e `https:`, impedindo DOM-based XSS
 * via esquemas como `javascript:` ou `data:`.
 */
export function getSafeExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}
