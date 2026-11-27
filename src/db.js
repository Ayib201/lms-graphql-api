/**
 * Base de données en mémoire (seed de démonstration).
 * Les données sont réinitialisées à chaque redémarrage du serveur.
 *
 * Les IDs internes sont "bruts" (ex. "c1") ; l'API expose des IDs globaux
 * opaques (base64 de "Type:id") — voir ids.js.
 */

let seq = 100;
/** Génère un nouvel identifiant interne, ex. newId('c') → "c101". */
export const newId = (prefix) => `${prefix}${++seq}`;
export const now = () => new Date().toISOString();

const T0 = '2026-01-10T09:00:00.000Z';

export const db = {
  /** Jetons d'accès de test → id utilisateur (simule un JWT/OIDC). */
  sessions: {
    'admin-token': 'u1',
    'ines-token': 'u2',
    'karim-token': 'u3',
    'alice-token': 'u4',
    'bob-token': 'u5',
  },

  users: [
    { id: 'u1', role: 'ADMIN', email: 'sophie.admin@lms.test', displayName: 'Sophie Admin', avatarUrl: null, createdAt: T0 },
    {
      id: 'u2', role: 'INSTRUCTOR', email: 'ines.martin@lms.test', displayName: 'Inès Martin', avatarUrl: 'https://cdn.lms.test/avatars/ines.png',
      bio: 'Architecte API, 12 ans d’expérience sur GraphQL et REST.', headline: 'Architecte logiciel', createdAt: T0,
    },
    {
      id: 'u3', role: 'INSTRUCTOR', email: 'karim.benali@lms.test', displayName: 'Karim Benali', avatarUrl: null,
      bio: 'Ingénieur DevOps & data.', headline: 'Ingénieur DevOps', createdAt: T0,
    },
    { id: 'u4', role: 'STUDENT', email: 'alice.dupont@lms.test', displayName: 'Alice Dupont', avatarUrl: null, createdAt: T0 },
    { id: 'u5', role: 'STUDENT', email: 'bob.leroy@lms.test', displayName: 'Bob Leroy', avatarUrl: null, createdAt: T0 },
  ],

  categories: [
    { id: 'cat1', name: 'Développement web', slug: 'developpement-web', parentId: null },
    { id: 'cat2', name: 'Data & DevOps', slug: 'data-devops', parentId: null },
    { id: 'cat3', name: 'APIs', slug: 'apis', parentId: 'cat1' },
  ],

  courses: [
    {
      id: 'c1', slug: 'maitriser-graphql', title: 'Maîtriser GraphQL',
      summary: 'Concevoir, sécuriser et optimiser une API GraphQL de production.',
      description: '## Programme\n- Schéma & typage\n- Resolvers & DataLoader\n- Sécurité', level: 'INTERMEDIATE',
      status: 'PUBLISHED', language: 'fr', coverImageUrl: 'https://cdn.lms.test/covers/graphql.png', categoryId: 'cat3',
      tags: ['graphql', 'api', 'backend'], capacity: null, averageRating: 4.7,
      publishedAt: '2026-03-01T10:00:00.000Z', createdAt: '2026-02-01T10:00:00.000Z', updatedAt: '2026-03-01T10:00:00.000Z',
    },
    {
      id: 'c2', slug: 'introduction-api-rest', title: 'Introduction aux API REST',
      summary: 'Les bases du protocole HTTP et de la conception d’API REST.',
      description: null, level: 'BEGINNER', status: 'PUBLISHED', language: 'fr', coverImageUrl: null, categoryId: 'cat3',
      tags: ['rest', 'api', 'http'], capacity: null, averageRating: 4.4,
      publishedAt: '2026-02-01T10:00:00.000Z', createdAt: '2026-01-15T10:00:00.000Z', updatedAt: '2026-02-01T10:00:00.000Z',
    },
    {
      id: 'c3', slug: 'data-engineering-avance', title: 'Data Engineering avancé',
      summary: 'Pipelines, orchestration et qualité des données à grande échelle.',
      description: null, level: 'ADVANCED', status: 'DRAFT', language: 'fr', coverImageUrl: null, categoryId: 'cat2',
      tags: ['data', 'spark'], capacity: null, averageRating: null,
      publishedAt: null, createdAt: '2026-10-01T10:00:00.000Z', updatedAt: '2026-10-01T10:00:00.000Z',
    },
    {
      id: 'c4', slug: 'atelier-docker', title: 'Atelier Docker (places limitées)',
      summary: 'Atelier pratique en petit groupe : conteneuriser une application.',
      description: null, level: 'BEGINNER', status: 'PUBLISHED', language: 'fr', coverImageUrl: null, categoryId: 'cat2',
      tags: ['docker', 'devops'], capacity: 1, averageRating: 4.9,
      publishedAt: '2026-04-01T10:00:00.000Z', createdAt: '2026-03-15T10:00:00.000Z', updatedAt: '2026-04-01T10:00:00.000Z',
    },
    {
      id: 'c5', slug: 'jquery-pour-debutants', title: 'jQuery pour débutants',
      summary: 'Ancien cours, retiré du catalogue.',
      description: null, level: 'BEGINNER', status: 'ARCHIVED', language: 'fr', coverImageUrl: null, categoryId: 'cat1',
      tags: ['javascript'], capacity: null, averageRating: 3.9,
      publishedAt: '2024-01-01T10:00:00.000Z', createdAt: '2023-12-01T10:00:00.000Z', updatedAt: '2026-01-01T10:00:00.000Z',
    },
  ],

  /** Table d'association N-N Course ↔ Instructor. */
  courseInstructors: [
    { courseId: 'c1', instructorId: 'u2' },
    { courseId: 'c2', instructorId: 'u2' },
    { courseId: 'c2', instructorId: 'u3' },
    { courseId: 'c3', instructorId: 'u3' },
    { courseId: 'c4', instructorId: 'u3' },
    { courseId: 'c5', instructorId: 'u3' },
  ],

  /** Relation réflexive N-N : courseId requiert prerequisiteId. */
  coursePrerequisites: [{ courseId: 'c1', prerequisiteId: 'c2' }],

  modules: [
    { id: 'm1', courseId: 'c1', title: 'Fondamentaux', description: 'Schéma, types et opérations.', position: 1 },
    { id: 'm2', courseId: 'c1', title: 'Aller plus loin', description: 'Performance et temps réel.', position: 2 },
    { id: 'm3', courseId: 'c2', title: 'HTTP & REST', description: null, position: 1 },
    { id: 'm4', courseId: 'c3', title: 'Architecture des pipelines', description: null, position: 1 },
    { id: 'm5', courseId: 'c4', title: 'Premiers conteneurs', description: null, position: 1 },
    { id: 'm6', courseId: 'c5', title: 'Sélecteurs', description: null, position: 1 },
  ],

  lessons: [
    {
      id: 'l1', moduleId: 'm1', title: 'Pourquoi GraphQL ?', position: 1, type: 'VIDEO', durationMinutes: 12,
      isPreview: true, isPublished: true, publishedAt: '2026-03-01T10:00:00.000Z',
      content: { videoUrl: 'https://cdn.lms.test/videos/graphql-intro.mp4', durationSeconds: 720, transcript: 'Bienvenue…', subtitlesUrl: null },
    },
    {
      id: 'l2', moduleId: 'm1', title: 'Le système de types', position: 2, type: 'ARTICLE', durationMinutes: 15,
      isPreview: false, isPublished: true, publishedAt: '2026-03-01T10:00:00.000Z',
      content: { body: '# Le système de types\nScalars, objets, interfaces, unions, enums, inputs…' },
    },
    {
      id: 'l3', moduleId: 'm1', title: 'Quiz : les bases de GraphQL', position: 3, type: 'QUIZ', durationMinutes: 10,
      isPreview: false, isPublished: true, publishedAt: '2026-03-01T10:00:00.000Z',
      content: {
        passingScore: 70,
        questions: [
          {
            id: 'q1', prompt: 'Quelle opération GraphQL sert à lire des données ?', allowMultiple: false,
            choices: [
              { id: 'ch1', label: 'Query', isCorrect: true },
              { id: 'ch2', label: 'Mutation', isCorrect: false },
              { id: 'ch3', label: 'Subscription', isCorrect: false },
            ],
          },
          {
            id: 'q2', prompt: 'Lesquels font partie du système de types GraphQL ?', allowMultiple: true,
            choices: [
              { id: 'ch4', label: 'interface', isCorrect: true },
              { id: 'ch5', label: 'union', isCorrect: true },
              { id: 'ch6', label: 'foreign key', isCorrect: false },
            ],
          },
          {
            id: 'q3', prompt: 'Quel outil permet d’éviter le problème N+1 ?', allowMultiple: false,
            choices: [
              { id: 'ch7', label: 'DataLoader', isCorrect: true },
              { id: 'ch8', label: 'Redux', isCorrect: false },
              { id: 'ch9', label: 'Webpack', isCorrect: false },
            ],
          },
        ],
      },
    },
    {
      id: 'l4', moduleId: 'm2', title: 'DataLoader et le problème N+1', position: 1, type: 'VIDEO', durationMinutes: 18,
      isPreview: false, isPublished: true, publishedAt: '2026-03-01T10:00:00.000Z',
      content: { videoUrl: 'https://cdn.lms.test/videos/dataloader.mp4', durationSeconds: 1080, transcript: null, subtitlesUrl: null },
    },
    {
      id: 'l5', moduleId: 'm2', title: 'Subscriptions (brouillon)', position: 2, type: 'ARTICLE', durationMinutes: 20,
      isPreview: false, isPublished: false, publishedAt: null,
      content: { body: '# Subscriptions\nÀ venir…' },
    },
    {
      id: 'l6', moduleId: 'm3', title: 'Verbes HTTP et codes de statut', position: 1, type: 'VIDEO', durationMinutes: 14,
      isPreview: true, isPublished: true, publishedAt: '2026-02-01T10:00:00.000Z',
      content: { videoUrl: 'https://cdn.lms.test/videos/http.mp4', durationSeconds: 840, transcript: null, subtitlesUrl: null },
    },
    {
      id: 'l7', moduleId: 'm3', title: 'Quiz REST', position: 2, type: 'QUIZ', durationMinutes: 5,
      isPreview: false, isPublished: true, publishedAt: '2026-02-01T10:00:00.000Z',
      content: {
        passingScore: 50,
        questions: [{
          id: 'q4', prompt: 'Quel verbe HTTP est idempotent ?', allowMultiple: false,
          choices: [{ id: 'ch10', label: 'PUT', isCorrect: true }, { id: 'ch11', label: 'POST', isCorrect: false }],
        }],
      },
    },
    {
      id: 'l8', moduleId: 'm4', title: 'Batch vs streaming', position: 1, type: 'ARTICLE', durationMinutes: 25,
      isPreview: false, isPublished: false, publishedAt: null, content: { body: 'Brouillon…' },
    },
    {
      id: 'l9', moduleId: 'm5', title: 'Votre premier Dockerfile', position: 1, type: 'VIDEO', durationMinutes: 30,
      isPreview: false, isPublished: true, publishedAt: '2026-04-01T10:00:00.000Z',
      content: { videoUrl: 'https://cdn.lms.test/videos/docker.mp4', durationSeconds: 1800, transcript: null, subtitlesUrl: null },
    },
    {
      id: 'l10', moduleId: 'm6', title: 'Le sélecteur $', position: 1, type: 'ARTICLE', durationMinutes: 8,
      isPreview: false, isPublished: true, publishedAt: '2024-01-01T10:00:00.000Z', content: { body: '$(".item")…' },
    },
  ],

  enrollments: [
    { id: 'e1', studentId: 'u4', courseId: 'c2', status: 'COMPLETED', enrolledAt: '2026-02-05T10:00:00.000Z', completedAt: '2026-02-20T10:00:00.000Z', expiresAt: null },
    { id: 'e2', studentId: 'u4', courseId: 'c1', status: 'ACTIVE', enrolledAt: '2026-03-05T10:00:00.000Z', completedAt: null, expiresAt: null },
    { id: 'e3', studentId: 'u5', courseId: 'c4', status: 'ACTIVE', enrolledAt: '2026-04-02T10:00:00.000Z', completedAt: null, expiresAt: null },
  ],

  lessonProgress: [
    { enrollmentId: 'e1', lessonId: 'l6', status: 'COMPLETED', lastPositionSeconds: 840, bestScore: null, attempts: 0, startedAt: '2026-02-06T10:00:00.000Z', completedAt: '2026-02-06T10:20:00.000Z', updatedAt: '2026-02-06T10:20:00.000Z' },
    { enrollmentId: 'e1', lessonId: 'l7', status: 'COMPLETED', lastPositionSeconds: null, bestScore: 100, attempts: 1, startedAt: '2026-02-20T09:50:00.000Z', completedAt: '2026-02-20T10:00:00.000Z', updatedAt: '2026-02-20T10:00:00.000Z' },
    { enrollmentId: 'e2', lessonId: 'l1', status: 'COMPLETED', lastPositionSeconds: 720, bestScore: null, attempts: 0, startedAt: '2026-03-06T10:00:00.000Z', completedAt: '2026-03-06T10:15:00.000Z', updatedAt: '2026-03-06T10:15:00.000Z' },
  ],
};

/** Journalise les accès "base de données" pour visualiser l'effet du DataLoader. */
export function logQuery(table, keyCount) {
  if (process.env.LOG_DB === '0') return;
  console.log(`  [db] SELECT ${table} — batch de ${keyCount} clé(s)`);
}
