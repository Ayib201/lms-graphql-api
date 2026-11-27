import { db } from '../db.js';
import { decodeId } from '../ids.js';
import { badUserInput, forbidden } from '../errors.js';
import { canEditCourse, hasActiveEnrollment, isAdmin } from '../domain.js';
import { pubsub } from '../pubsub.js';

/**
 * Subscriptions : l'autorisation est vérifiée AU MOMENT DE L'ABONNEMENT
 * (rôle via @auth, puis appartenance au cours ici).
 */
export const Subscription = {
  lessonPublished: {
    subscribe: (_, { courseId }, { viewer }) => {
      const course = db.courses.find((c) => c.id === decodeId(courseId, 'Course'));
      if (!course) throw badUserInput('Cours introuvable.');
      if (!canEditCourse(viewer, course) && !hasActiveEnrollment(viewer, course.id)) {
        throw forbidden('Réservé aux inscrits et aux formateurs du cours.');
      }
      return pubsub.subscribe('LESSON_PUBLISHED', course.id);
    },
    resolve: (lesson) => lesson,
  },

  progressUpdated: {
    subscribe: (_, { enrollmentId, courseId }, { viewer }) => {
      if ((enrollmentId == null) === (courseId == null)) {
        throw badUserInput('Fournir exactement un argument parmi "enrollmentId" et "courseId".');
      }
      if (enrollmentId) {
        const enrollment = db.enrollments.find((e) => e.id === decodeId(enrollmentId, 'Enrollment'));
        if (!enrollment) throw badUserInput('Inscription introuvable.');
        const course = db.courses.find((c) => c.id === enrollment.courseId);
        if (enrollment.studentId !== viewer.id && !isAdmin(viewer) && !canEditCourse(viewer, course)) {
          throw forbidden('Vous ne pouvez suivre que votre propre progression.');
        }
        return pubsub.subscribe('PROGRESS_UPDATED_ENROLLMENT', enrollment.id);
      }
      const course = db.courses.find((c) => c.id === decodeId(courseId, 'Course'));
      if (!course) throw badUserInput('Cours introuvable.');
      if (!canEditCourse(viewer, course)) throw forbidden('Réservé aux formateurs du cours.');
      return pubsub.subscribe('PROGRESS_UPDATED_COURSE', course.id);
    },
    // Le payload ne contient que l'ID : on relit l'état à jour.
    resolve: (enrollmentId) => db.enrollments.find((e) => e.id === enrollmentId),
  },
};
