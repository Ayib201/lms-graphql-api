import { GraphQLError } from 'graphql';

/* ---------------------------------------------------------------------
 * 1) Erreurs GraphQL (canal `errors` de la réponse)
 *    → techniques, inattendues ou de sécurité.
 * ------------------------------------------------------------------- */

export const unauthenticated = (message = 'Authentification requise.') =>
  new GraphQLError(message, { extensions: { code: 'UNAUTHENTICATED' } });

export const forbidden = (message = 'Accès refusé.') =>
  new GraphQLError(message, { extensions: { code: 'FORBIDDEN' } });

export const badUserInput = (message) =>
  new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

/* ---------------------------------------------------------------------
 * 2) Erreurs métier (dans le payload : `errors: [UserError!]!`)
 *    → prévisibles, typées dans le schéma, gérées par l'UI.
 * ------------------------------------------------------------------- */

export const validationError = (message, path) => ({
  __typename: 'ValidationError', code: 'VALIDATION_FAILED', message, path,
});

export const notFoundError = (resourceId, path, message = 'Ressource introuvable.') => ({
  __typename: 'NotFoundError', code: 'NOT_FOUND', message, path, resourceId: String(resourceId),
});

export const businessError = (code, message, path = null) => ({
  __typename: 'BusinessRuleError', code, message, path,
});

export const prerequisiteNotMetError = (missingCourses, path) => ({
  __typename: 'PrerequisiteNotMetError',
  code: 'PREREQUISITE_NOT_MET',
  message: `Prérequis non validés : ${missingCourses.map((c) => `« ${c.title} »`).join(', ')}.`,
  path,
  missingCourses,
});
