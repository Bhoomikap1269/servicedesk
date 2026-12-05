import { describe, expect, it } from 'vitest';
import { can, isRole } from '../../src/domain/roles';
import { canTransition, nextStatuses } from '../../src/domain/status';

describe('role permissions (REQ-03)', () => {
  it('lets every role create and comment on tickets', () => {
    for (const role of ['requester', 'agent', 'admin'] as const) {
      expect(can(role, 'ticket:create')).toBe(true);
      expect(can(role, 'ticket:comment')).toBe(true);
    }
  });

  it('keeps requesters from seeing all tickets or changing status', () => {
    expect(can('requester', 'ticket:read:all')).toBe(false);
    expect(can('requester', 'ticket:transition')).toBe(false);
    expect(can('requester', 'ticket:assign')).toBe(false);
  });

  it('limits user management to admins', () => {
    expect(can('agent', 'user:change-role')).toBe(false);
    expect(can('admin', 'user:change-role')).toBe(true);
  });

  it('rejects unknown role strings', () => {
    expect(isRole('admin')).toBe(true);
    expect(isRole('superuser')).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});

describe('status workflow (REQ-05)', () => {
  it.each([
    ['open', 'in_progress'],
    ['open', 'closed'],
    ['in_progress', 'resolved'],
    ['in_progress', 'open'],
    ['resolved', 'closed'],
    ['resolved', 'in_progress'],
  ] as const)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    ['open', 'resolved'],
    ['closed', 'open'],
    ['closed', 'in_progress'],
    ['open', 'open'],
  ] as const)('blocks %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('treats closed as final', () => {
    expect(nextStatuses('closed')).toEqual([]);
  });
});
