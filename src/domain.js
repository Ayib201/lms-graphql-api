/**
 * Couche domaine : règles d'autorisation "sur la ressource" et calculs métier.
 *
 * La directive @auth vérifie le RÔLE ("un INSTRUCTOR peut-il publier ?") ;
 * ce module vérifie la RESSOURCE ("CET instructor est-il formateur de CE cours ?").
 */
import { db, now } from './db.js';

const ACCESS_STATUSES = ['ACTIVE', 'COMPLETED'];

export const isAdmin = (viewer) => viewer?.role === 'ADMIN';

export const isCourseInstructor = (viewer, courseId) =>
  !!viewer && db.courseInstructors.some((ci) => ci.courseId === courseId && ci.instructorId === viewer.id);

/** Peut modifier le cours : formateur du cours ou admin. */
export const canEditCourse = (viewer, course) => isAdmin(viewer) || isCourseInstructor(viewer, course.id);

export const findEnrollment = (studentId, courseId) =>
  db.enrollments.find((e) => e.studentId === studentId && e.courseId === courseId) ?? null;

/** Inscription donnant accès au contenu (ACTIVE ou COMPLETED). */
export const hasActiveEnrollment = (viewer, courseId) => {
  if (!viewer) return false;
  const enrollment = findEnrollment(viewer.id, courseId);
  return !!enrollment && ACCESS_STATUSES.includes(enrollment.status);
};

/**
 * Visibilité d'un cours :
 * - PUBLISHED : tout le monde ;
 * - ARCHIVED  : inscrits + formateurs/admin ;
 * - DRAFT / IN_REVIEW : formateurs du cours + admin.
 */
export function canViewCourse(viewer, course) {
  if (!course) return false;
  if (course.status === 'PUBLISHED') return true;
  if (canEditCourse(viewer, course)) return true;
  return course.status === 'ARCHIVED' && hasActiveEnrollment(viewer, course.id);
}

export const courseOfLesson = (lesson) => {
  const module = db.modules.find((m) => m.id === lesson.moduleId);
  return db.courses.find((c) => c.id === module.courseId);
};

/** Une leçon non publiée n'est visible que par ceux qui peuvent éditer le cours. */
export function canViewLesson(viewer, lesson) {
  const course = courseOfLesson(lesson);
  if (!canViewCourse(viewer, course)) return false;
  return lesson.isPublished || canEditCourse(viewer, course);
}

/** Accès au contenu : aperçu gratuit, inscrit, ou formateur. */
export function canAccessLessonContent(viewer, lesson) {
  const course = courseOfLesson(lesson);
  return lesson.isPreview || canEditCourse(viewer, course) || hasActiveEnrollment(viewer, course.id);
}

/** Leçons publiées d'un cours, dans l'ordre pédagogique (module puis leçon). */
export function publishedLessonsOfCourse(courseId) {
  return db.modules
    .filter((m) => m.courseId === courseId)
    .sort((a, b) => a.position - b.position)
    .flatMap((m) => db.lessons.filter((l) => l.moduleId === m.id && l.isPublished).sort((a, b) => a.position - b.position));
}

export const courseDuration = (courseId) =>
  publishedLessonsOfCourse(courseId).reduce((sum, l) => sum + l.durationMinutes, 0);

/**
 * Progression agrégée d'une inscription — CALCULÉE à partir des LessonProgress
 * (source de vérité unique, aucun pourcentage stocké).
 */
export function computeCourseProgress(enrollment) {
  const lessons = publishedLessonsOfCourse(enrollment.courseId);
  const records = db.lessonProgress.filter((p) => p.enrollmentId === enrollment.id);
  const byLesson = new Map(records.map((p) => [p.lessonId, p]));

  const completed = lessons.filter((l) => byLesson.get(l.id)?.status === 'COMPLETED');
  const nextLesson = lessons.find((l) => byLesson.get(l.id)?.status !== 'COMPLETED') ?? null;
  const lastActivityAt = records.map((p) => p.updatedAt).filter(Boolean).sort().at(-1) ?? null;
  const total = lessons.length;

  return {
    percentage: total ? Math.round((completed.length / total) * 1000) / 10 : 0,
    completedLessonsCount: completed.length,
    totalLessonsCount: total,
    nextLesson,
    lastActivityAt,
    lessons: lessons.map((l) => byLesson.get(l.id) ?? {
      enrollmentId: enrollment.id, lessonId: l.id, status: 'NOT_STARTED',
      lastPositionSeconds: null, bestScore: null, attempts: 0, startedAt: null, completedAt: null,
    }),
  };
}

/** Récupère (ou crée) l'enregistrement de progression d'une leçon. */
export function upsertLessonProgress(enrollmentId, lessonId) {
  let record = db.lessonProgress.find((p) => p.enrollmentId === enrollmentId && p.lessonId === lessonId);
  if (!record) {
    record = {
      enrollmentId, lessonId, status: 'NOT_STARTED', lastPositionSeconds: null,
      bestScore: null, attempts: 0, startedAt: null, completedAt: null, updatedAt: null,
    };
    db.lessonProgress.push(record);
  }
  return record;
}

/** Si toutes les leçons publiées sont complétées, l'inscription passe à COMPLETED. Renvoie true si c'est le cas maintenant. */
export function completeEnrollmentIfDone(enrollment) {
  if (enrollment.status !== 'ACTIVE') return false;
  const progress = computeCourseProgress(enrollment);
  if (progress.totalLessonsCount > 0 && progress.completedLessonsCount === progress.totalLessonsCount) {
    enrollment.status = 'COMPLETED';
    enrollment.completedAt = now();
    return true;
  }
  return false;
}
