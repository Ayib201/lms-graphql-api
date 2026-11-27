import { GraphQLError, GraphQLScalarType, Kind } from 'graphql';

const invalid = (message) => new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

function parseDateTime(value) {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw invalid(`DateTime invalide : ${value} (format ISO-8601 attendu).`);
  }
  return new Date(value).toISOString();
}

function parseUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    return url.toString();
  } catch {
    throw invalid(`URL invalide : ${value} (http/https attendu).`);
  }
}

export const DateTime = new GraphQLScalarType({
  name: 'DateTime',
  serialize: (v) => (v instanceof Date ? v.toISOString() : v),
  parseValue: parseDateTime,
  parseLiteral: (ast) => (ast.kind === Kind.STRING ? parseDateTime(ast.value) : (() => { throw invalid('DateTime doit être une chaîne.'); })()),
});

export const URL_SCALAR = new GraphQLScalarType({
  name: 'URL',
  serialize: (v) => v,
  parseValue: parseUrl,
  parseLiteral: (ast) => (ast.kind === Kind.STRING ? parseUrl(ast.value) : (() => { throw invalid('URL doit être une chaîne.'); })()),
});
