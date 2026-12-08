// Run:  npx tsx --test tests/reviewPermissions.test.ts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canDeleteReview } from '../src/utils/reviewPermissions';

describe('canDeleteReview', () => {
  const owner = 'user-1';
  const other = 'user-2';

  it('CITIZEN can delete only their own review', () => {
    assert.equal(canDeleteReview({ id: owner, role: 'CITIZEN' }, owner), true);
    assert.equal(canDeleteReview({ id: other, role: 'CITIZEN' }, owner), false);
  });

  it('ADMIN can delete any review', () => {
    assert.equal(canDeleteReview({ id: 'admin-1', role: 'ADMIN' }, owner), true);
    assert.equal(canDeleteReview({ id: owner, role: 'ADMIN' }, owner), true);
  });

  it('STAFF can never delete a review — not others\', not even their own', () => {
    assert.equal(canDeleteReview({ id: other, role: 'STAFF' }, owner), false);
    assert.equal(canDeleteReview({ id: owner, role: 'STAFF' }, owner), false);
  });

  it('an unrecognised role is denied', () => {
    assert.equal(canDeleteReview({ id: owner, role: 'GUEST' as never }, owner), false);
  });
});
