# API GraphQL — Système de gestion de cours de formation (LMS)

Implémentation exécutable de la conception : schéma SDL, resolvers, DataLoader,
autorisation par directives, erreurs métier typées et subscriptions temps réel.
Une collection **Bruno** prête à l'emploi permet de tester toute l'API.

## Démarrage

```powershell
npm install
```

```powershell
npm start
```

L'API écoute sur **http://localhost:4000/graphql**.
En ouvrant cette URL dans un navigateur, vous obtenez **GraphiQL** (explorateur interactif du schéma).

> Les données sont **en mémoire** : chaque redémarrage du serveur remet le jeu de démonstration à zéro.
> Pour masquer les logs `[db]` du DataLoader : `$env:LOG_DB="0"; npm start`.

## Tester avec Bruno

1. Dans Bruno : **Open Collection** → sélectionner le dossier `bruno/`.
2. En haut à droite, choisir l'environnement **Local**.
3. Lancer les requêtes dossier par dossier (clic droit sur un dossier → **Run**) ou la collection entière.

Chaque requête contient des **tests automatiques** (onglet *Tests*) et une **documentation** (onglet *Docs*).
Les dossiers 03, 04 et 05 sont des **scénarios** : exécutez-les dans l'ordre (les IDs créés sont
transmis entre requêtes via des variables). Pour rejouer un scénario, redémarrez le serveur.

| Dossier | Contenu |
|---|---|
| 01 - Catalogue (public) | Pagination cursor, recherche/filtres, détail d'un cours, `node(id)`, démo N+1 |
| 02 - Étudiant (Alice) | `viewer`, `myEnrollments`, progression, contenu protégé |
| 03 - Formateur (Inès) | `createCourse` → `addModule` → `addLesson` → `publishLesson` → `publishCourse` → `archiveCourse` |
| 04 - Inscriptions | Succès + toutes les erreurs métier : `PREREQUISITE_NOT_MET`, `ALREADY_ENROLLED`, `COURSE_FULL`, `COURSE_NOT_PUBLISHED`, `NOT_FOUND` |
| 05 - Progression et quiz | `updateLessonProgress`, `completeLesson`, `submitQuiz` (échec, succès, `NOT_ENROLLED`, validation) jusqu'à la complétion du cours |
| 06 - Sécurité et erreurs | `UNAUTHENTICATED`, `FORBIDDEN` (rôle et ressource), `@ownerOrAdmin`, erreur de validation GraphQL |

Exécution en ligne de commande (optionnel) :

```powershell
cd bruno; npx @usebruno/cli run --env Local
```

### Comptes de test

L'authentification est simulée par des jetons fixes (header `Authorization: Bearer <jeton>`),
déjà configurés dans l'environnement Bruno :

| Jeton | Utilisateur | Rôle |
|---|---|---|
| `admin-token` | Sophie Admin | ADMIN |
| `ines-token` | Inès Martin | INSTRUCTOR (Maîtriser GraphQL, API REST) |
| `karim-token` | Karim Benali | INSTRUCTOR (API REST, Data, Docker, jQuery) |
| `alice-token` | Alice Dupont | STUDENT (a terminé API REST, inscrite à Maîtriser GraphQL) |
| `bob-token` | Bob Leroy | STUDENT (inscrit à l'atelier Docker) |

Sans header : visiteur anonyme (catalogue public uniquement).

### Jeu de données

| Cours | Statut | Particularité |
|---|---|---|
| Maîtriser GraphQL | PUBLISHED | prérequis : API REST ; 1 leçon brouillon ; quiz (score min. 70) |
| Introduction aux API REST | PUBLISHED | aucun prérequis |
| Data Engineering avancé | DRAFT | invisible pour les étudiants |
| Atelier Docker | PUBLISHED | capacité 1, déjà occupée par Bob → `COURSE_FULL` |
| jQuery pour débutants | ARCHIVED | → `COURSE_NOT_PUBLISHED` |

## Subscriptions (temps réel)

Bruno ne gère pas les flux GraphQL temps réel. Elles sont exposées en **SSE** (Server-Sent Events) et se testent avec `curl`
ou dans GraphiQL :

**Suivre l'activité de la classe « API REST »** (formatrice Inès) :

```powershell
curl.exe -N http://localhost:4000/graphql -H "Authorization: Bearer ines-token" -H "Accept: text/event-stream" -H "Content-Type: application/json" --data-binary "@subscriptions/progress-updated.json"
```

Laissez ce terminal ouvert. Dans Bruno, inscrivez Bob au cours API REST (dossier 04, requête 01) :
chaque progression de Bob sur ce cours apparaît en direct sous la forme `event: next`.

**Être notifié d'une nouvelle leçon publiée** dans « Maîtriser GraphQL » (étudiante Alice) :

```powershell
curl.exe -N http://localhost:4000/graphql -H "Authorization: Bearer alice-token" -H "Accept: text/event-stream" -H "Content-Type: application/json" --data-binary "@subscriptions/lesson-published.json"
```

L'événement est émis dès qu'un formateur de ce cours appelle `publishLesson` sur une de ses leçons.

## Architecture du code

```
src/
├── schema.graphql          Schéma SDL documenté (source de vérité du contrat)
├── index.js                Serveur graphql-yoga (HTTP + SSE + GraphiQL)
├── context.js              Authentification (Bearer) + DataLoaders par requête
├── directives.js           Implémentation de @auth et @ownerOrAdmin
├── loaders.js              DataLoaders (batch des accès → pas de N+1)
├── domain.js               Règles métier : visibilité, droits sur la ressource, calcul de progression
├── errors.js               Erreurs GraphQL (UNAUTHENTICATED, FORBIDDEN…) vs erreurs métier (UserError)
├── pagination.js           Pagination Relay (cursor)
├── ids.js                  IDs globaux opaques (base64 "Type:id")
├── pubsub.js               Bus d'événements des subscriptions
├── scalars.js              Scalars DateTime et URL
├── db.js                   Base en mémoire + jeu de démonstration
└── resolvers/
    ├── types.js            Resolvers des types (relations via DataLoader)
    ├── query.js
    ├── mutation.js
    └── subscription.js
bruno/                      Collection Bruno (49 requêtes, tests inclus)
subscriptions/              Requêtes de subscription prêtes à l'emploi (curl / SSE)
```

### Choix clés visibles dans le code

- **N+1** : chaque relation (`instructors`, `modules`, `lessons`, `enrollmentsCount`…) passe par un DataLoader
  (`loaders.js`). La requête « Démo N+1 » le montre dans la console : un seul batch par relation.
- **Autorisation en deux niveaux** : le **rôle** est vérifié par la directive `@auth` (`directives.js`),
  la **ressource** (« formateur de CE cours ») par la couche domaine (`domain.js`).
- **Erreurs** : erreurs de sécurité/techniques dans `errors[]` (`extensions.code`) ; erreurs métier
  typées dans le payload (`errors: [UserError!]!`), avec `path` vers le champ fautif.
- **Progression calculée** : seule la progression par leçon est stockée ; le pourcentage, la prochaine leçon
  et la complétion du cours en sont dérivés.
