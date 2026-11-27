import { db, newId, now } from '../db.js';
import { decodeId } from '../ids.js';
import {
  businessError, forbidden, notFoundError, prerequisiteNotMetError, validationError,
} from '../errors.js';
import {
  canEditCourse, canViewCourse, canViewLesson, completeEnrollmentIfDone, computeCourseProgress,
  courseOfLesson, findEnrollment, isAdmin, publishedLessonsOfCourse, upsertLessonProgress,
} from '../domain.js';
import { pubsub, publishProgress } from '../pubsub.js';

/* =====================================================================
 * Helpers
 * =================================================================== */

/** Payload d'échec : résultat null + erreurs métier. */
const fail = (key, ...errors) => ({ [key]: null, errors });

const slugify = (text) => text.normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

function uniqueSlug(title) {
  const base = slugify(title) || 'cours';
  let slug = base;
  for (let i = 2; db.courses.some((c) => c.slug === slug); i += 1) slug = `${base}-${i}`;
  return slug;
}

/** Validations communes aux champs d'un cours (création et mise à jour partielle). */
function validateCourseFields(input, errors) {
  if (input.title != null && (input.title.trim().length < 3 || input.title.length > 120)) {
    errors.push(validationError('Le titre doit contenir entre 3 et 120 caractères.', ['input', 'title']));
  }
  if (input.summary != null && (input.summary.trim().length === 0 || input.summary.length > 280)) {
    errors.push(validationError('Le résumé est obligatoire et limité à 280 caractères.', ['input', 'summary']));
  }
  if (input.capacity != null && input.capacity < 1) {
    errors.push(validationError('La capacité doit être un entier strictement positif.', ['input', 'capacity']));
  }
  if (input.language != null && !/^[a-z]{2}$/.test(input.language)) {
    errors.push(validationError('Code langue ISO 639-1 attendu (ex. "fr").', ['input', 'language']));
  }
  let categoryId;
  if (input.categoryId != null) {
    categoryId = decodeId(input.categoryId, 'Category');
    if (!db.categories.some((c) => c.id === categoryId)) {
      errors.push(notFoundError(input.categoryId, ['input', 'categoryId'], 'Catégorie introuvable.'));
    }
  }
  return { categoryId };
}

/**
 * Charge un cours éditable par le viewer.
 * - inexistant (ou invisible) → erreur métier NOT_FOUND ;
 * - visible mais pas formateur → erreur GraphQL FORBIDDEN (sécurité).
 */
function loadEditableCourse(globalId, viewer, path) {
  const course = db.courses.find((c) => c.id === decodeId(globalId, 'Course'));
  if (!course || !canViewCourse(viewer, course)) return { error: notFoundError(globalId, path, 'Cours introuvable.') };
  if (!canEditCourse(viewer, course)) throw forbidden('Vous n’êtes pas formateur de ce cours.');
  return { course };
}

function loadEditableModule(globalId, viewer, path) {
  const module = db.modules.find((m) => m.id === decodeId(globalId, 'Module'));
  const course = module && db.courses.find((c) => c.id === module.courseId);
  if (!module || !canViewCourse(viewer, course)) return { error: notFoundError(globalId, path, 'Module introuvable.') };
  if (!canEditCourse(viewer, course)) throw forbidden('Vous n’êtes pas formateur de ce cours.');
  return { module, course };
}

function loadEditableLesson(globalId, viewer, path) {
  const lesson = db.lessons.find((l) => l.id === decodeId(globalId, 'Lesson'));
  if (!lesson || !canViewLesson(viewer, lesson)) return { error: notFoundError(globalId, path, 'Leçon introuvable.') };
  const course = courseOfLesson(lesson);
  if (!canEditCourse(viewer, course)) throw forbidden('Vous n’êtes pas formateur de ce cours.');
  return { lesson, course };
}

/** Insère un élément à une position (1-based) en décalant les suivants. */
function insertAt(siblings, item, position) {
  const max = siblings.length + 1;
  const pos = position == null ? max : Math.min(Math.max(position, 1), max);
  siblings.filter((s) => s.position >= pos).forEach((s) => { s.position += 1; });
  item.position = pos;
}

/** Valide un LessonContentInput (@oneOf) et le convertit en modèle interne. */
function buildLessonContent(contentInput, errors, path) {
  const [kind] = Object.keys(contentInput);
  const value = contentInput[kind];

  if (kind === 'video') {
    if (value.durationSeconds <= 0) errors.push(validationError('La durée de la vidéo doit être positive.', [...path, 'video', 'durationSeconds']));
    return { type: 'VIDEO', content: { videoUrl: value.videoUrl, durationSeconds: value.durationSeconds, transcript: value.transcript ?? null, subtitlesUrl: null } };
  }
  if (kind === 'article') {
    if (!value.body.trim()) errors.push(validationError('Le corps de l’article est obligatoire.', [...path, 'article', 'body']));
    return { type: 'ARTICLE', content: { body: value.body } };
  }

  // quiz
  if (value.passingScore < 0 || value.passingScore > 100) {
    errors.push(validationError('Le score minimal doit être compris entre 0 et 100.', [...path, 'quiz', 'passingScore']));
  }
  if (value.questions.length === 0) {
    errors.push(validationError('Un quiz doit contenir au moins une question.', [...path, 'quiz', 'questions']));
  }
  const questions = value.questions.map((q, i) => {
    const qPath = [...path, 'quiz', 'questions', String(i)];
    const correct = q.choices.filter((c) => c.isCorrect).length;
    if (q.choices.length < 2) errors.push(validationError('Au moins deux choix par question.', [...qPath, 'choices']));
    if (correct === 0) errors.push(validationError('Au moins une bonne réponse par question.', [...qPath, 'choices']));
    if (!q.allowMultiple && correct > 1) errors.push(validationError('Une seule bonne réponse si allowMultiple = false.', [...qPath, 'choices']));
    return {
      id: newId('q'), prompt: q.prompt, allowMultiple: q.allowMultiple ?? false,
      choices: q.choices.map((c) => ({ id: newId('ch'), label: c.label, isCorrect: c.isCorrect })),
    };
  });
  return { type: 'QUIZ', content: { passingScore: value.passingScore, questions } };
}

/**
 * Contexte d'apprentissage d'une leçon pour l'étudiant courant :
 * leçon visible + inscription ACTIVE/COMPLETED au cours.
 */
function loadLearningContext(lessonGlobalId, viewer) {
  const path = ['input', 'lessonId'];
  const lesson = db.lessons.find((l) => l.id === decodeId(lessonGlobalId, 'Lesson'));
  if (!lesson || !lesson.isPublished || !canViewLesson(viewer, lesson)) {
    return { error: notFoundError(lessonGlobalId, path, 'Leçon introuvable.') };
  }
  const course = courseOfLesson(lesson);
  const enrollment = findEnrollment(viewer.id, course.id);
  if (!enrollment || !['ACTIVE', 'COMPLETED'].includes(enrollment.status)) {
    return { error: businessError('NOT_ENROLLED', `Vous devez être inscrit au cours « ${course.title} » pour progresser sur cette leçon.`, path) };
  }
  return { lesson, course, enrollment };
}

function markCompleted(record) {
  const ts = now();
  if (record.status !== 'COMPLETED') {
    record.status = 'COMPLETED';
    record.startedAt ??= ts;
    record.completedAt = ts;
  }
  record.updatedAt = ts;
}

/* =====================================================================
 * Mutations
 * =================================================================== */

export const Mutation = {
  // ------------------------------------------------------------------
  // Gestion de cours
  // ------------------------------------------------------------------

  createCourse: (_, { input }, ctx) => {
    const { viewer } = ctx;
    const errors = [];
    const { categoryId } = validateCourseFields(input, errors);

    const instructorIds = new Set(viewer.role === 'INSTRUCTOR' ? [viewer.id] : []);
    (input.coInstructorIds ?? []).forEach((gid, i) => {
      const id = decodeId(gid, 'User');
      const user = db.users.find((u) => u.id === id && u.role === 'INSTRUCTOR');
      if (!user) errors.push(notFoundError(gid, ['input', 'coInstructorIds', String(i)], 'Formateur introuvable.'));
      else instructorIds.add(id);
    });
    if (instructorIds.size === 0) {
      errors.push(validationError('Un cours doit avoir au moins un formateur.', ['input', 'coInstructorIds']));
    }

    const prerequisiteIds = (input.prerequisiteIds ?? []).map((gid, i) => {
      const id = decodeId(gid, 'Course');
      if (!db.courses.some((c) => c.id === id)) errors.push(notFoundError(gid, ['input', 'prerequisiteIds', String(i)], 'Cours prérequis introuvable.'));
      return id;
    });

    if (errors.length) return fail('course', ...errors);

    const ts = now();
    const course = {
      id: newId('c'), slug: uniqueSlug(input.title), title: input.title.trim(), summary: input.summary.trim(),
      description: input.description ?? null, level: input.level, status: 'DRAFT', language: input.language,
      coverImageUrl: input.coverImageUrl ?? null, categoryId: categoryId ?? null,
      tags: [...new Set((input.tags ?? []).map((t) => t.toLowerCase()))], capacity: input.capacity ?? null,
      averageRating: null, publishedAt: null, createdAt: ts, updatedAt: ts,
    };
    db.courses.push(course);
    instructorIds.forEach((instructorId) => db.courseInstructors.push({ courseId: course.id, instructorId }));
    prerequisiteIds.forEach((prerequisiteId) => db.coursePrerequisites.push({ courseId: course.id, prerequisiteId }));

    ctx.resetLoaders();
    return { course, errors: [] };
  },

  updateCourse: (_, { input }, ctx) => {
    const { course, error } = loadEditableCourse(input.courseId, ctx.viewer, ['input', 'courseId']);
    if (error) return fail('course', error);
    if (course.status === 'ARCHIVED') {
      return fail('course', businessError('INVALID_STATE_TRANSITION', 'Un cours archivé ne peut plus être modifié.', ['input', 'courseId']));
    }

    const errors = [];
    const { categoryId } = validateCourseFields(input, errors);
    if (errors.length) return fail('course', ...errors);

    const fields = ['title', 'summary', 'description', 'level', 'coverImageUrl', 'capacity'];
    fields.forEach((f) => { if (input[f] !== undefined) course[f] = input[f]; });
    if (input.tags != null) course.tags = [...new Set(input.tags.map((t) => t.toLowerCase()))];
    if (input.categoryId !== undefined) course.categoryId = categoryId ?? null;
    course.updatedAt = now();

    ctx.resetLoaders();
    return { course, errors: [] };
  },

  publishCourse: (_, { courseId }, ctx) => {
    const path = ['courseId'];
    const { course, error } = loadEditableCourse(courseId, ctx.viewer, path);
    if (error) return fail('course', error);

    if (!['DRAFT', 'IN_REVIEW'].includes(course.status)) {
      return fail('course', businessError('INVALID_STATE_TRANSITION', `Impossible de publier un cours au statut ${course.status}.`, path));
    }
    if (publishedLessonsOfCourse(course.id).length === 0) {
      return fail('course', businessError('COURSE_HAS_NO_LESSONS', 'Le cours doit contenir au moins une leçon publiée.', path));
    }

    const ts = now();
    Object.assign(course, { status: 'PUBLISHED', publishedAt: ts, updatedAt: ts });
    ctx.resetLoaders();
    return { course, errors: [] };
  },

  archiveCourse: (_, { courseId }, ctx) => {
    const path = ['courseId'];
    const { course, error } = loadEditableCourse(courseId, ctx.viewer, path);
    if (error) return fail('course', error);
    if (course.status !== 'PUBLISHED') {
      return fail('course', businessError('INVALID_STATE_TRANSITION', `Seul un cours PUBLISHED peut être archivé (statut actuel : ${course.status}).`, path));
    }
    Object.assign(course, { status: 'ARCHIVED', updatedAt: now() });
    ctx.resetLoaders();
    return { course, errors: [] };
  },

  addModule: (_, { input }, ctx) => {
    const { course, error } = loadEditableCourse(input.courseId, ctx.viewer, ['input', 'courseId']);
    if (error) return fail('module', error);
    if (input.title.trim().length < 2) {
      return fail('module', validationError('Le titre du module doit contenir au moins 2 caractères.', ['input', 'title']));
    }

    const module = { id: newId('m'), courseId: course.id, title: input.title.trim(), description: input.description ?? null };
    insertAt(db.modules.filter((m) => m.courseId === course.id), module, input.position);
    db.modules.push(module);
    course.updatedAt = now();

    ctx.resetLoaders();
    return { module, errors: [] };
  },

  addLesson: (_, { input }, ctx) => {
    const { module, course, error } = loadEditableModule(input.moduleId, ctx.viewer, ['input', 'moduleId']);
    if (error) return fail('lesson', error);

    const errors = [];
    if (input.title.trim().length < 2) errors.push(validationError('Le titre de la leçon doit contenir au moins 2 caractères.', ['input', 'title']));
    if (input.durationMinutes <= 0) errors.push(validationError('La durée doit être positive.', ['input', 'durationMinutes']));
    const { type, content } = buildLessonContent(input.content, errors, ['input', 'content']);
    if (errors.length) return fail('lesson', ...errors);

    const lesson = {
      id: newId('l'), moduleId: module.id, title: input.title.trim(), type, durationMinutes: input.durationMinutes,
      isPreview: input.isPreview ?? false, isPublished: false, publishedAt: null, content,
    };
    insertAt(db.lessons.filter((l) => l.moduleId === module.id), lesson, input.position);
    db.lessons.push(lesson);
    course.updatedAt = now();

    ctx.resetLoaders();
    return { lesson, errors: [] };
  },

  updateLesson: (_, { input }, ctx) => {
    const { lesson, course, error } = loadEditableLesson(input.lessonId, ctx.viewer, ['input', 'lessonId']);
    if (error) return fail('lesson', error);

    const errors = [];
    if (input.title != null && input.title.trim().length < 2) errors.push(validationError('Le titre de la leçon doit contenir au moins 2 caractères.', ['input', 'title']));
    if (input.durationMinutes != null && input.durationMinutes <= 0) errors.push(validationError('La durée doit être positive.', ['input', 'durationMinutes']));
    const built = input.content ? buildLessonContent(input.content, errors, ['input', 'content']) : null;
    if (errors.length) return fail('lesson', ...errors);

    if (input.title != null) lesson.title = input.title.trim();
    if (input.durationMinutes != null) lesson.durationMinutes = input.durationMinutes;
    if (input.isPreview != null) lesson.isPreview = input.isPreview;
    if (built) Object.assign(lesson, built);
    course.updatedAt = now();

    ctx.resetLoaders();
    return { lesson, errors: [] };
  },

  publishLesson: (_, { lessonId }, ctx) => {
    const { lesson, course, error } = loadEditableLesson(lessonId, ctx.viewer, ['lessonId']);
    if (error) return fail('lesson', error);
    if (lesson.isPublished) {
      return fail('lesson', businessError('INVALID_STATE_TRANSITION', 'Cette leçon est déjà publiée.', ['lessonId']));
    }

    Object.assign(lesson, { isPublished: true, publishedAt: now() });
    course.updatedAt = now();
    pubsub.publish('LESSON_PUBLISHED', course.id, lesson); // → Subscription.lessonPublished

    ctx.resetLoaders();
    return { lesson, errors: [] };
  },

  reorderLessons: (_, { input }, ctx) => {
    const { module, error } = loadEditableModule(input.moduleId, ctx.viewer, ['input', 'moduleId']);
    if (error) return fail('module', error);

    const lessons = db.lessons.filter((l) => l.moduleId === module.id);
    const orderedIds = input.orderedLessonIds.map((gid) => decodeId(gid, 'Lesson'));
    const sameSet = orderedIds.length === lessons.length
      && new Set(orderedIds).size === orderedIds.length
      && lessons.every((l) => orderedIds.includes(l.id));
    if (!sameSet) {
      return fail('module', validationError('La liste doit contenir exactement toutes les leçons du module, sans doublon.', ['input', 'orderedLessonIds']));
    }

    orderedIds.forEach((id, index) => { lessons.find((l) => l.id === id).position = index + 1; });
    ctx.resetLoaders();
    return { module, errors: [] };
  },

  // ------------------------------------------------------------------
  // Inscriptions
  // ------------------------------------------------------------------

  enrollInCourse: (_, { input }, ctx) => {
    const { viewer } = ctx;

    // Cible : soi-même, ou un autre étudiant si ADMIN.
    let studentId = viewer.id;
    if (input.studentId != null) {
      studentId = decodeId(input.studentId, 'User');
      if (studentId !== viewer.id && !isAdmin(viewer)) throw forbidden('Seul un administrateur peut inscrire un autre étudiant.');
    }
    const student = db.users.find((u) => u.id === studentId);
    if (!student || student.role !== 'STUDENT') {
      return fail('enrollment', notFoundError(input.studentId ?? '', ['input', 'studentId'], 'Étudiant introuvable (studentId requis pour un ADMIN).'));
    }

    const path = ['input', 'courseId'];
    const course = db.courses.find((c) => c.id === decodeId(input.courseId, 'Course'));
    // Un brouillon invisible est traité comme inexistant (on ne divulgue pas son existence).
    if (!course || (['DRAFT', 'IN_REVIEW'].includes(course.status) && !canEditCourse(viewer, course))) {
      return fail('enrollment', notFoundError(input.courseId, path, 'Cours introuvable.'));
    }
    if (course.status !== 'PUBLISHED') {
      return fail('enrollment', businessError('COURSE_NOT_PUBLISHED', `Le cours « ${course.title} » n’est pas ouvert aux inscriptions (statut : ${course.status}).`, path));
    }

    const existing = findEnrollment(studentId, course.id);
    if (existing && ['ACTIVE', 'COMPLETED'].includes(existing.status)) {
      return fail('enrollment', businessError('ALREADY_ENROLLED', `Déjà inscrit au cours « ${course.title} ».`, path));
    }

    const seatsTaken = db.enrollments.filter((e) => e.courseId === course.id && ['ACTIVE', 'COMPLETED'].includes(e.status)).length;
    if (course.capacity != null && seatsTaken >= course.capacity) {
      return fail('enrollment', businessError('COURSE_FULL', `Le cours « ${course.title} » est complet (${course.capacity} place(s)).`, path));
    }

    const missing = db.coursePrerequisites
      .filter((p) => p.courseId === course.id)
      .map((p) => db.courses.find((c) => c.id === p.prerequisiteId))
      .filter((pre) => findEnrollment(studentId, pre.id)?.status !== 'COMPLETED');
    if (missing.length) return fail('enrollment', prerequisiteNotMetError(missing, path));

    const ts = now();
    let enrollment = existing;
    if (enrollment) {
      // Réinscription après annulation / expiration : on réactive (la progression est conservée).
      Object.assign(enrollment, { status: 'ACTIVE', enrolledAt: ts, completedAt: null });
    } else {
      enrollment = { id: newId('e'), studentId, courseId: course.id, status: 'ACTIVE', enrolledAt: ts, completedAt: null, expiresAt: null };
      db.enrollments.push(enrollment);
    }

    ctx.resetLoaders();
    return { enrollment, errors: [] };
  },

  cancelEnrollment: (_, { enrollmentId }, ctx) => {
    const { viewer } = ctx;
    const path = ['enrollmentId'];
    const enrollment = db.enrollments.find((e) => e.id === decodeId(enrollmentId, 'Enrollment'));
    if (!enrollment || (enrollment.studentId !== viewer.id && !isAdmin(viewer))) {
      return fail('enrollment', notFoundError(enrollmentId, path, 'Inscription introuvable.'));
    }
    if (enrollment.status !== 'ACTIVE') {
      return fail('enrollment', businessError('INVALID_STATE_TRANSITION', `Seule une inscription ACTIVE peut être annulée (statut : ${enrollment.status}).`, path));
    }
    enrollment.status = 'CANCELLED';
    ctx.resetLoaders();
    return { enrollment, errors: [] };
  },

  // ------------------------------------------------------------------
  // Progression
  // ------------------------------------------------------------------

  updateLessonProgress: (_, { input }, ctx) => {
    const { lesson, enrollment, error } = loadLearningContext(input.lessonId, ctx.viewer);
    if (error) return { lessonProgress: null, courseProgress: null, courseCompleted: false, errors: [error] };

    if (input.lastPositionSeconds != null) {
      const max = lesson.type === 'VIDEO' ? lesson.content.durationSeconds : Infinity;
      if (input.lastPositionSeconds < 0 || input.lastPositionSeconds > max) {
        return {
          lessonProgress: null, courseProgress: null, courseCompleted: false,
          errors: [validationError(`La position doit être comprise entre 0 et ${max} secondes.`, ['input', 'lastPositionSeconds'])],
        };
      }
    }

    const record = upsertLessonProgress(enrollment.id, lesson.id);
    const ts = now();
    if (record.status === 'NOT_STARTED') Object.assign(record, { status: 'IN_PROGRESS', startedAt: ts });
    if (input.lastPositionSeconds != null) record.lastPositionSeconds = input.lastPositionSeconds;
    record.updatedAt = ts;

    publishProgress(enrollment);
    ctx.resetLoaders();
    return { lessonProgress: record, courseProgress: computeCourseProgress(enrollment), courseCompleted: false, errors: [] };
  },

  completeLesson: (_, { input }, ctx) => {
    const { lesson, enrollment, error } = loadLearningContext(input.lessonId, ctx.viewer);
    if (error) return { lessonProgress: null, courseProgress: null, courseCompleted: false, errors: [error] };
    if (lesson.type === 'QUIZ') {
      return {
        lessonProgress: null, courseProgress: null, courseCompleted: false,
        errors: [businessError('INVALID_STATE_TRANSITION', 'Un quiz se valide via la mutation submitQuiz.', ['input', 'lessonId'])],
      };
    }

    const record = upsertLessonProgress(enrollment.id, lesson.id);
    markCompleted(record); // idempotent
    const courseCompleted = completeEnrollmentIfDone(enrollment);

    publishProgress(enrollment);
    ctx.resetLoaders();
    return { lessonProgress: record, courseProgress: computeCourseProgress(enrollment), courseCompleted, errors: [] };
  },

  submitQuiz: (_, { input }, ctx) => {
    const failure = (...errors) => ({ score: null, passed: null, lessonProgress: null, errors });

    const { lesson, enrollment, error } = loadLearningContext(input.lessonId, ctx.viewer);
    if (error) return failure(error);
    if (lesson.type !== 'QUIZ') {
      return failure(validationError('Cette leçon n’est pas un quiz.', ['input', 'lessonId']));
    }

    // 1. Validation des réponses
    const { questions, passingScore } = lesson.content;
    const errors = [];
    const answersByQuestion = new Map();
    input.answers.forEach((answer, i) => {
      const path = ['input', 'answers', String(i)];
      const question = questions.find((q) => q.id === decodeId(answer.questionId, 'QuizQuestion'));
      if (!question) {
        errors.push(validationError('Cette question n’appartient pas au quiz.', [...path, 'questionId']));
        return;
      }
      if (answersByQuestion.has(question.id)) {
        errors.push(validationError('Question répondue plusieurs fois.', [...path, 'questionId']));
        return;
      }
      const choiceIds = answer.choiceIds.map((gid) => decodeId(gid, 'QuizChoice'));
      if (choiceIds.some((id) => !question.choices.some((c) => c.id === id))) {
        errors.push(validationError('Choix inconnu pour cette question.', [...path, 'choiceIds']));
        return;
      }
      if (!question.allowMultiple && choiceIds.length > 1) {
        errors.push(validationError('Une seule réponse autorisée pour cette question.', [...path, 'choiceIds']));
        return;
      }
      answersByQuestion.set(question.id, new Set(choiceIds));
    });
    if (errors.length) return failure(...errors);

    // 2. Correction côté serveur (une question non répondue compte comme fausse)
    const correctCount = questions.filter((q) => {
      const selected = answersByQuestion.get(q.id);
      const expected = q.choices.filter((c) => c.isCorrect).map((c) => c.id);
      return selected && selected.size === expected.length && expected.every((id) => selected.has(id));
    }).length;
    const score = Math.round((correctCount / questions.length) * 100);
    const passed = score >= passingScore;

    // 3. Mise à jour de la progression
    const record = upsertLessonProgress(enrollment.id, lesson.id);
    const ts = now();
    record.attempts += 1;
    record.bestScore = Math.max(record.bestScore ?? 0, score);
    record.startedAt ??= ts;
    record.updatedAt = ts;
    if (passed) {
      markCompleted(record);
      completeEnrollmentIfDone(enrollment);
    } else if (record.status !== 'COMPLETED') {
      record.status = 'IN_PROGRESS';
    }

    publishProgress(enrollment);
    ctx.resetLoaders();
    return { score, passed, lessonProgress: record, errors: [] };
  },
};
