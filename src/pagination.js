import { badUserInput } from './errors.js';

const MAX_PAGE_SIZE = 100;

const encodeCursor = (index) => Buffer.from(`cursor:${index}`).toString('base64');
function decodeCursor(cursor) {
  const raw = Buffer.from(cursor, 'base64').toString('utf8');
  const index = Number(raw.replace('cursor:', ''));
  if (!raw.startsWith('cursor:') || !Number.isInteger(index) || index < 0) {
    throw badUserInput(`Curseur invalide : ${cursor}`);
  }
  return index;
}

/**
 * Pagination Relay (cursor-based) sur une liste déjà filtrée/triée.
 * En base réelle, le curseur encoderait la clé de tri (keyset pagination).
 */
export function paginate(items, { first = 20, after } = {}) {
  if (first < 0 || first > MAX_PAGE_SIZE) {
    throw badUserInput(`"first" doit être compris entre 0 et ${MAX_PAGE_SIZE}.`);
  }
  const start = after ? decodeCursor(after) + 1 : 0;
  const slice = items.slice(start, start + first);
  const edges = slice.map((node, i) => ({ cursor: encodeCursor(start + i), node }));
  return {
    edges,
    totalCount: items.length,
    pageInfo: {
      hasNextPage: start + first < items.length,
      hasPreviousPage: start > 0,
      startCursor: edges[0]?.cursor ?? null,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
  };
}
