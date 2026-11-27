import { db } from '../db.js';
import { decodeId, fromGlobalId } from '../ids.js';
import { paginate } from '../pagination.js';
import { badUserInput, forbidden } from '../errors.js';
import {
  canEditCourse, canViewCourse, canViewLesson, courseDuration, findEnrollment, isAdmin, isCourseInstructor,
} from '../domain.js';

/** IDs de la catégorie et de toutes ses sous-catégories. */
function categoryTree(categoryId) {
  const ids = [categoryId];
  for (let i = 0; i < ids.length; i += 1) {
    db.categories.filter((c) => c.parentId === ids[i]).forEach((c) => ids.push(c.id));
  }
  return ids;
}

const enrollmentCount = (courseId) =>
  db.enrollments.filter((e) => e.courseId === courseId && ['ACTIVE', 'COMPLETED'].includes(e.status)).length;

function relevance(course, query) {
  if (!query) return 0;
  const q = query.toLowerCase();
  let score = 0;
  if (course.title.toLowerCase().includes(q)) score += 3;
  if (course.summary.toLowerCase().includes(q)) score += 2;
  if (course.tags.some((t) => t.toLowerCase().includes(q))) score += 1;
  return score;
}

const SORTERS = {
  NEWEST: (a, b) => (b.publishedAt ?? b.createdAt).localeCompare(a.publishedAt ?? a.createdAt),
  POPULARITY: (a, b) => enrollmentCount(b.id) - enrollmentCount(a.id),
  RATING: (a, b) => (b.averageRating ?? -1) - (a.averageRating ?? -1),
  TITLE_ASC: (a, b) => a.title.localeCompare(b.title, 'fr'),
};

export const Query = {
  node: (_, { id }, { viewer, loaders }) => {
    const parsed = fromGlobalId(id);
    if (!parsed) return null;
    const visible = async (loader, check, typename) => {
      const obj = await loader.load(parsed.id);
      return obj && check(obj) ? { ...obj, __typename: typename } : null;
    };
    switch (parsed.type) {
      case 'Course': return visible(loaders.courseById, (c) => canViewCourse(viewer, c), 'Course');
      case 'Lesson': return visible(loaders.lessonById, (l) => canViewLesson(viewer, l), 'Lesson');
      case 'Module': return visible(loaders.moduleById, (m) => canViewCourse(viewer, db.courses.find((c) => c.id === m.courseId)), 'Module');
      case 'Category': return visible(loaders.categoryById, () => true, 'Category');
      case 'User': return loaders.userById.load(parsed.id);
      case 'Enrollment': return visible(loaders.enrollmentById, (e) => !!viewer && (
        e.studentId === viewer.id || isAdmin(viewer) || isCourseInstructor(viewer, e.courseId)), 'Enrollment');
      default: return null;
    }
  },

  viewer: (_, __, { viewer, loaders }) => (viewer ? loaders.userById.load(viewer.id) : null),

  courses: (_, { filter: rawFilter, sort, first, after }, { viewer }) => {
    const filter = rawFilter ?? {};
    const statuses = filter.status?.length ? filter.status : ['PUBLISHED'];
    const categoryIds = filter.categoryId ? categoryTree(decodeId(filter.categoryId, 'Category')) : null;
    const instructorId = filter.instructorId ? decodeId(filter.instructorId, 'User') : null;
    const query = filter.query?.trim();

    let items = db.courses.filter((c) => statuses.includes(c.status)
      && canViewCourse(viewer, c) // les brouillons ne remontent qu'à leurs formateurs / admins
      && (!query || relevance(c, query) > 0)
      && (!filter.levels?.length || filter.levels.includes(c.level))
      && (!categoryIds || categoryIds.includes(c.categoryId))
      && (!filter.tags?.length || filter.tags.some((t) => c.tags.includes(t.toLowerCase())))
      && (!instructorId || isCourseInstructor({ id: instructorId }, c.id))
      && (!filter.language || c.language === filter.language)
      && (filter.maxDurationMinutes == null || courseDuration(c.id) <= filter.maxDurationMinutes));

    items = sort === 'RELEVANCE'
      ? items.sort((a, b) => relevance(b, query) - relevance(a, query) || SORTERS.POPULARITY(a, b))
      : items.sort(SORTERS[sort]);

    return paginate(items, { first, after });
  },

  course: (_, { id, slug }, { viewer }) => {
    if ((id == null) === (slug == null)) throw badUserInput('Fournir exactement un argument parmi "id" et "slug".');
    const course = id
      ? db.courses.find((c) => c.id === decodeId(id, 'Course'))
      : db.courses.find((c) => c.slug === slug);
    return canViewCourse(viewer, course) ? course : null;
  },

  lesson: (_, { id }, { viewer }) => {
    const lesson = db.lessons.find((l) => l.id === decodeId(id, 'Lesson'));
    return lesson && canViewLesson(viewer, lesson) ? lesson : null;
  },

  categories: () => db.categories,

  myEnrollments: (_, { status, first, after }, { viewer }) => {
    const items = db.enrollments
      .filter((e) => e.studentId === viewer.id && (!status || e.status === status))
      .sort((a, b) => b.enrolledAt.localeCompare(a.enrolledAt));
    return paginate(items, { first, after });
  },

  studentProgress: (_, { courseId, studentId }, { viewer }) => {
    const course = db.courses.find((c) => c.id === decodeId(courseId, 'Course'));
    if (!course) return null;
    const targetId = studentId ? decodeId(studentId, 'User') : viewer.id;

    if (viewer.role === 'STUDENT' && targetId !== viewer.id) {
      throw forbidden('Un étudiant ne peut consulter que sa propre progression.');
    }
    if (viewer.role === 'INSTRUCTOR') {
      if (!studentId) throw badUserInput('"studentId" est requis pour un formateur.');
      if (!canEditCourse(viewer, course)) throw forbidden('Vous n’êtes pas formateur de ce cours.');
    }
    return findEnrollment(targetId, course.id);
  },
};
