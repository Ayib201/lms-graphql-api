import { db } from './db.js';
import { unauthenticated } from './errors.js';
import { createLoaders } from './loaders.js';

/**
 * Construit le contexte GraphQL de chaque requête :
 *  1. Authentification (couche transport) : lecture du header
 *     `Authorization: Bearer <token>`. Ici les jetons sont des jetons de test
 *     (voir db.sessions) ; en production on validerait un JWT / OIDC.
 *  2. Instanciation de DataLoaders neufs (cache propre à la requête).
 *
 * Sans header → viewer = null (visiteur anonyme, catalogue public accessible).
 */
export function createContext({ request }) {
  const header = request.headers.get('authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();

  let viewer = null;
  if (token) {
    const userId = db.sessions[token];
    if (!userId) throw unauthenticated('Jeton d’accès invalide ou expiré.');
    const user = db.users.find((u) => u.id === userId);
    viewer = { id: user.id, role: user.role };
  }

  const context = { viewer, loaders: createLoaders() };
  /** À appeler après une écriture : évite de lire des données périmées en cache. */
  context.resetLoaders = () => { context.loaders = createLoaders(); };
  return context;
}
