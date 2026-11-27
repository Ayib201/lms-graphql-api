import { db } from '../db.js';
import { toGlobalId } from '../ids.js';
import { paginate } from '../pagination.js';
import { forbidden } from '../errors.js';
import {
  canAccessLessonContent, canEditCourse, canViewCourse, canViewLesson, computeCourseProgress,
} from '../domain.js';
import { DateTime, URL_SCALAR } from '../scalars.js';

const USER_TYPES = { STUDENT: 'Student', INSTRUCTOR: 'Instructor', ADMIN: 'Admin' };
const CONTENT_TYPES = { VIDEO: 'VideoContent', ARTICLE: 'ArticleContent', QUIZ: 'QuizContent' };

const userFields = {
  id: (u) => toGlobalId('User', u.id),
};

/** Resolvers des types objets, interfaces et unions. */
export const typeResolvers = {
  DateTime,
  URL: URL_SCALAR,

  // --- Interfaces & unions : résolution du type concret ---
  Node: {
    __resolveType: (obj) => obj.__typename ?? USER_TYPES[obj.role],
  },
  User: {
    __resolveType: (u) => USER_TYPES[u.role],
  },
  UserError: {
    __resolveType: (e) => e.__typename,
  },
  LessonContent: {
    __resolveType: (c) => c.__typename,
  },

  // --- Utilisateurs ---
  Student: {
    ...userFields,
    enrollments: (student, { status, first, after }) => {
      const items = db.enrollments
        .filter((e) => e.studentId === student.id && (!status || e.status === status))
        .sort((a, b) => b.enrolledAt.localeCompare(a.enrolledAt));
      return paginate(items, { first, after });
    },
  },
  Instructor: {
    ...userFields,
    courses: (instructor, { status, first, after }, { viewer }) => {
      const courseIds = db.courseInstructors.filter((ci) => ci.instructorId === instructor.id).map((ci) => ci.courseId);
      const items = db.courses.filter((c) => courseIds.includes(c.id)
        && (!status || c.status === status)
        && canViewCourse(viewer, c));
      return paginate(items, { first, after });
    },
  },
  Admin: userFields,

  // --- Catalogue ---
  Category: {
    id: (c) => toGlobalId('Category', c.id),
    parent: (c, _, { loaders }) => (c.parentId ? loaders.categoryById.load(c.parentId) : null),
    children: (c) => db.categories.filter((child) => child.parentId === c.id),
  },

  Course: {
    id: (c) => toGlobalId('Course', c.id),
    category: (c, _, { loaders }) => (c.categoryId ? loaders.categoryById.load(c.categoryId) : null),
    instructors: (c, _, { loaders }) => loaders.instructorsByCourseId.load(c.id),
    prerequisites: (c, _, { loaders }) => loaders.prerequisitesByCourseId.load(c.id),
    modules: (c, _, { loaders }) => loaders.modulesByCourseId.load(c.id),
    durationMinutes: async (c, _, { loaders }) => {
      const lessons = await loaders.lessonsByCourseId.load(c.id);
      return lessons.filter((l) => l.isPublished).reduce((sum, l) => sum + l.durationMinutes, 0);
    },
    lessonsCount: async (c, _, { loaders }) => {
      const lessons = await loaders.lessonsByCourseId.load(c.id);
      return lessons.filter((l) => l.isPublished).length;
    },
    enrollmentsCount: (c, _, { loaders }) => loaders.enrollmentCountByCourseId.load(c.id),
    enrollments: (c, { status, first, after }, { viewer }) => {
      // @auth a vérifié le rôle ; ici on vérifie la ressource (formateur DE CE cours).
      if (!canEditCourse(viewer, c)) throw forbidden('Seuls les formateurs de ce cours peuvent voir ses inscriptions.');
      const items = db.enrollments.filter((e) => e.courseId === c.id && (!status || e.status === status));
      return paginate(items, { first, after });
    },
    viewerEnrollment: (c, _, { viewer, loaders }) =>
      (viewer?.role === 'STUDENT' ? loaders.enrollmentByStudentAndCourse.load(`${viewer.id}:${c.id}`) : null),
  },

  Module: {
    id: (m) => toGlobalId('Module', m.id),
    course: (m, _, { loaders }) => loaders.courseById.load(m.courseId),
    lessons: async (m, _, { viewer, loaders }) => {
      const lessons = await loaders.lessonsByModuleId.load(m.id);
      return lessons.filter((l) => canViewLesson(viewer, l));
    },
    durationMinutes: async (m, _, { loaders }) => {
      const lessons = await loaders.lessonsByModuleId.load(m.id);
      return lessons.filter((l) => l.isPublished).reduce((sum, l) => sum + l.durationMinutes, 0);
    },
  },

  Lesson: {
    id: (l) => toGlobalId('Lesson', l.id),
    module: (l, _, { loaders }) => loaders.moduleById.load(l.moduleId),
    content: (l, _, { viewer }) => {
      if (!canAccessLessonContent(viewer, l)) return null;
      return { __typename: CONTENT_TYPES[l.type], ...l.content };
    },
    viewerProgress: async (l, _, { viewer, loaders }) => {
      if (viewer?.role !== 'STUDENT') return null;
      const module = await loaders.moduleById.load(l.moduleId);
      const enrollment = await loaders.enrollmentByStudentAndCourse.load(`${viewer.id}:${module.courseId}`);
      if (!enrollment) return null;
      const records = await loaders.progressByEnrollmentId.load(enrollment.id);
      return records.find((p) => p.lessonId === l.id) ?? {
        lessonId: l.id, status: 'NOT_STARTED', attempts: 0,
      };
    },
  },

  ArticleContent: {
    estimatedReadingMinutes: (a) => Math.max(1, Math.ceil(a.body.split(/\s+/).length / 200)),
  },
  QuizQuestion: {
    id: (q) => toGlobalId('QuizQuestion', q.id),
  },
  QuizChoice: {
    id: (c) => toGlobalId('QuizChoice', c.id),
    // `isCorrect` existe en base mais n'est PAS dans le schéma : jamais exposé.
  },

  // --- Inscriptions & progression ---
  Enrollment: {
    id: (e) => toGlobalId('Enrollment', e.id),
    student: (e, _, { loaders }) => loaders.userById.load(e.studentId),
    course: (e, _, { loaders }) => loaders.courseById.load(e.courseId),
    progress: (e) => computeCourseProgress(e),
  },
  LessonProgress: {
    lesson: (p, _, { loaders }) => loaders.lessonById.load(p.lessonId),
  },
};
