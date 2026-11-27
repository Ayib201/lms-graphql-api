/**
 * Identifiants globaux opaques (convention Relay) : base64("Type:idInterne").
 * Le client ne doit jamais interpréter ces IDs ; le serveur peut ainsi
 * retrouver n'importe quelle entité via Query.node(id).
 */

export const toGlobalId = (type, id) => Buffer.from(`${type}:${id}`, 'utf8').toString('base64');

export function fromGlobalId(globalId) {
  if (typeof globalId !== 'string') return null;
  const decoded = Buffer.from(globalId, 'base64').toString('utf8');
  const sep = decoded.indexOf(':');
  if (sep <= 0) return null;
  return { type: decoded.slice(0, sep), id: decoded.slice(sep + 1) };
}

/** Décode un ID global et vérifie son type. Renvoie l'ID interne, ou null. */
export function decodeId(globalId, expectedType) {
  const parsed = fromGlobalId(globalId);
  return parsed && parsed.type === expectedType ? parsed.id : null;
}
