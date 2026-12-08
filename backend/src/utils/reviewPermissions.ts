// Who may delete a review (Module 8 follow-up). Pure function so the
// rule can be tested without a database:
//   CITIZEN → only their own review
//   ADMIN   → any review
//   STAFF   → never
// (Editing is a separate, stricter rule — owner only — in
// review.service.ts's updateReview, unchanged.)
export type ReviewActorRole = 'CITIZEN' | 'STAFF' | 'ADMIN';

export function canDeleteReview(
  requester: { id: string; role: ReviewActorRole },
  reviewOwnerId: string
): boolean {
  if (requester.role === 'ADMIN') return true;
  if (requester.role === 'CITIZEN') return requester.id === reviewOwnerId;
  return false;
}
