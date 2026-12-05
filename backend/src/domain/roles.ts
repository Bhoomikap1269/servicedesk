export const ROLES = ['requester', 'agent', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/**
 * Permission map. Routes ask "can this role do X?" instead of checking role names
 * directly, so changing who can do what is a one-line edit here.
 */
export const PERMISSIONS = {
  'ticket:create': ['requester', 'agent', 'admin'],
  'ticket:read:own': ['requester', 'agent', 'admin'],
  'ticket:read:all': ['agent', 'admin'],
  'ticket:comment': ['requester', 'agent', 'admin'],
  'ticket:transition': ['agent', 'admin'],
  'ticket:assign': ['agent', 'admin'],
  'user:list': ['admin'],
  'user:change-role': ['admin'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}
