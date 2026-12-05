export const STATUSES = ['open', 'in_progress', 'resolved', 'closed'] as const;
export type Status = (typeof STATUSES)[number];

export const PRIORITIES = ['low', 'medium', 'high'] as const;
export type Priority = (typeof PRIORITIES)[number];

/**
 * Allowed status moves. Anything not listed is rejected with 409.
 *   open -> in_progress | closed (e.g. duplicate)
 *   in_progress -> resolved | open (handed back)
 *   resolved -> closed | in_progress (reopened)
 *   closed is final
 */
const TRANSITIONS: Record<Status, readonly Status[]> = {
  open: ['in_progress', 'closed'],
  in_progress: ['resolved', 'open'],
  resolved: ['closed', 'in_progress'],
  closed: [],
};

export function canTransition(from: Status, to: Status): boolean {
  return TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: Status): readonly Status[] {
  return TRANSITIONS[from];
}
