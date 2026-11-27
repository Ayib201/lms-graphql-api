import { createPubSub } from 'graphql-yoga';

/**
 * Bus d'événements des subscriptions.
 * En mémoire ici ; en production multi-instances : Redis Pub/Sub, Kafka…
 * (graphql-yoga accepte un `eventTarget` Redis sans changer le code métier).
 *
 * Topics :
 *  - LESSON_PUBLISHED            (courseId)      → Lesson
 *  - PROGRESS_UPDATED_ENROLLMENT (enrollmentId)  → enrollmentId
 *  - PROGRESS_UPDATED_COURSE     (courseId)      → enrollmentId
 */
export const pubsub = createPubSub();

export function publishProgress(enrollment) {
  pubsub.publish('PROGRESS_UPDATED_ENROLLMENT', enrollment.id, enrollment.id);
  pubsub.publish('PROGRESS_UPDATED_COURSE', enrollment.courseId, enrollment.id);
}
