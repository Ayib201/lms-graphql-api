import DataLoader from 'dataloader';
import { db, logQuery } from './db.js';

/**
 * DataLoaders — un jeu NEUF par requête HTTP (cache isolé par utilisateur).
 *
 * Chaque loader regroupe toutes les clés demandées pendant un même "tick"
 * d'exécution et effectue UN SEUL accès batch (équivalent `WHERE id IN (...)`),
 * ce qui supprime le problème N+1 lors de la résolution de listes imbriquées.
 *
 * Règle DataLoader : la fonction batch renvoie les résultats dans le MÊME
 * ordre que les clés reçues.
 */

const byId = (table, rows) => new DataLoader(async (ids) => {
  logQuery(`${table} WHERE id IN`, ids.length);
  const map = new Map(rows().filter((r) => ids.includes(r.id)).map((r) => [r.id, r]));
  return ids.map((id) => map.get(id) ?? null);
});

const groupedBy = (label, rows, foreignKey, sortKey) => new DataLoader(async (keys) => {
  logQuery(label, keys.length);
  const groups = new Map(keys.map((k) => [k, []]));
  for (const row of rows()) {
    if (groups.has(row[foreignKey])) groups.get(row[foreignKey]).push(row);
  }
  return keys.map((k) => (sortKey ? groups.get(k).sort((a, b) => a[sortKey] - b[sortKey]) : groups.get(k)));
});

export function createLoaders() {
  const loaders = {
    userById: byId('users', () => db.users),
    courseById: byId('courses', () => db.courses),
    categoryById: byId('categories', () => db.categories),
    moduleById: byId('modules', () => db.modules),
    lessonById: byId('lessons', () => db.lessons),
    enrollmentById: byId('enrollments', () => db.enrollments),

    /** Relation N-N Course → Instructors via la table d'association. */
    instructorsByCourseId: new DataLoader(async (courseIds) => {
      logQuery('course_instructors JOIN users WHERE course_id IN', courseIds.length);
      return courseIds.map((courseId) => db.courseInstructors
        .filter((ci) => ci.courseId === courseId)
        .map((ci) => db.users.find((u) => u.id === ci.instructorId)));
    }),

    prerequisitesByCourseId: new DataLoader(async (courseIds) => {
      logQuery('course_prerequisites JOIN courses WHERE course_id IN', courseIds.length);
      return courseIds.map((courseId) => db.coursePrerequisites
        .filter((p) => p.courseId === courseId)
        .map((p) => db.courses.find((c) => c.id === p.prerequisiteId)));
    }),

    modulesByCourseId: groupedBy('modules WHERE course_id IN', () => db.modules, 'courseId', 'position'),
    lessonsByModuleId: groupedBy('lessons WHERE module_id IN', () => db.lessons, 'moduleId', 'position'),
    progressByEnrollmentId: groupedBy('lesson_progress WHERE enrollment_id IN', () => db.lessonProgress, 'enrollmentId'),

    /** Inscription d'un étudiant à un cours — clé composite "studentId:courseId". */
    enrollmentByStudentAndCourse: new DataLoader(async (keys) => {
      logQuery('enrollments WHERE (student_id, course_id) IN', keys.length);
      return keys.map((key) => {
        const [studentId, courseId] = key.split(':');
        return db.enrollments.find((e) => e.studentId === studentId && e.courseId === courseId) ?? null;
      });
    }),

    /** Agrégat COUNT(*) GROUP BY course_id (inscriptions actives ou terminées). */
    enrollmentCountByCourseId: new DataLoader(async (courseIds) => {
      logQuery('COUNT(enrollments) GROUP BY course_id', courseIds.length);
      return courseIds.map((courseId) => db.enrollments
        .filter((e) => e.courseId === courseId && ['ACTIVE', 'COMPLETED'].includes(e.status)).length);
    }),
  };

  /** Leçons d'un cours (tous modules confondus, dans l'ordre), composé à partir des loaders ci-dessus. */
  loaders.lessonsByCourseId = new DataLoader(async (courseIds) => {
    const modulesPerCourse = await loaders.modulesByCourseId.loadMany(courseIds);
    return Promise.all(modulesPerCourse.map(async (modules) => {
      const lessonsPerModule = await loaders.lessonsByModuleId.loadMany(modules.map((m) => m.id));
      return lessonsPerModule.flat();
    }));
  });

  return loaders;
}
