import { defaultFieldResolver, isNonNullType } from 'graphql';
import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils';
import { forbidden, unauthenticated } from './errors.js';

/**
 * Implémente les directives d'autorisation déclarées dans le SDL :
 *  - @auth(requires: [Role!]!) : contrôle par RÔLE (sur un champ ou un type) ;
 *  - @ownerOrAdmin             : champ réservé à l'utilisateur concerné ou à un ADMIN.
 *
 * Le resolver d'origine est enveloppé : la vérification a lieu AVANT son exécution.
 * Pour les subscriptions, la vérification a lieu au moment de l'abonnement.
 */
export function applyAuthDirectives(schema) {
  return mapSchema(schema, {
    [MapperKind.OBJECT_FIELD]: (fieldConfig, _fieldName, typeName) => {
      const auth = getDirective(schema, fieldConfig, 'auth')?.[0]
        ?? getDirective(schema, schema.getType(typeName), 'auth')?.[0];
      const ownerOnly = !!getDirective(schema, fieldConfig, 'ownerOrAdmin')?.[0];
      if (!auth && !ownerOnly) return fieldConfig;

      const nonNull = isNonNullType(fieldConfig.type);

      /** Renvoie true si l'accès est autorisé, false si le champ doit valoir null ; lève sinon. */
      const check = (source, context) => {
        const { viewer } = context;
        if (auth) {
          if (!viewer) throw unauthenticated();
          if (!auth.requires.includes(viewer.role)) {
            throw forbidden(`Rôle requis : ${auth.requires.join(' ou ')} (rôle actuel : ${viewer.role}).`);
          }
        }
        if (ownerOnly) {
          const allowed = !!viewer && (viewer.role === 'ADMIN' || viewer.id === source?.id);
          if (!allowed) {
            if (nonNull) throw forbidden('Ce champ est réservé à son propriétaire ou à un administrateur.');
            return false;
          }
        }
        return true;
      };

      const { resolve = defaultFieldResolver, subscribe } = fieldConfig;

      if (subscribe) {
        fieldConfig.subscribe = (source, args, context, info) => {
          check(source, context);
          return subscribe(source, args, context, info);
        };
        return fieldConfig;
      }

      fieldConfig.resolve = (source, args, context, info) =>
        (check(source, context) ? resolve(source, args, context, info) : null);
      return fieldConfig;
    },
  });
}
