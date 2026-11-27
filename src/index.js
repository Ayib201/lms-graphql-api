import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createYoga } from 'graphql-yoga';
import { makeExecutableSchema } from '@graphql-tools/schema';

import { createContext } from './context.js';
import { applyAuthDirectives } from './directives.js';
import { typeResolvers } from './resolvers/types.js';
import { Query } from './resolvers/query.js';
import { Mutation } from './resolvers/mutation.js';
import { Subscription } from './resolvers/subscription.js';

const typeDefs = readFileSync(new URL('./schema.graphql', import.meta.url), 'utf8');

const schema = applyAuthDirectives(makeExecutableSchema({
  typeDefs,
  resolvers: { ...typeResolvers, Query, Mutation, Subscription },
}));

const yoga = createYoga({
  schema,
  context: createContext,
  graphqlEndpoint: '/graphql',
  // GraphiQL disponible dans le navigateur sur http://localhost:4000/graphql
  graphiql: { title: 'LMS GraphQL API' },
  // Les erreurs inattendues (bugs, base indisponible…) sont masquées côté client ;
  // les GraphQLError volontaires (UNAUTHENTICATED, FORBIDDEN…) passent telles quelles.
  maskedErrors: true,
});

const PORT = Number(process.env.PORT ?? 4000);
createServer(yoga).listen(PORT, () => {
  console.log(`🚀 API GraphQL LMS prête sur http://localhost:${PORT}/graphql`);
});
