import type { DSSRole } from '@dss-monorepo/auth-models';

/** Determines whether every required role or any one of them is needed. */
export type RoleMatch = 'all' | 'any';

/**
 * Portal hierarchy: which portal personas a role may present (a RECTOR may open the dean and director
 * views). Presentation only; authorization uses the token permissions (IAM-014).
 */
export const ROLE_HIERARCHY: Record<DSSRole, readonly DSSRole[]> = {
  SUPERADMIN: ['SUPERADMIN'],
  RECTOR: ['RECTOR', 'DECANO', 'DIRECTOR'],
  DECANO: ['DECANO', 'DIRECTOR'],
  DIRECTOR: ['DIRECTOR'],
};

export function hasRole(userRoles: readonly DSSRole[], required: DSSRole): boolean {
  return userRoles.some((role) => ROLE_HIERARCHY[role].includes(required));
}

export function hasAnyRole(userRoles: readonly DSSRole[], required: readonly DSSRole[]): boolean {
  return required.length > 0 && required.some((role) => hasRole(userRoles, role));
}

export function hasAllRoles(userRoles: readonly DSSRole[], required: readonly DSSRole[]): boolean {
  return required.length > 0 && required.every((role) => hasRole(userRoles, role));
}

export function hasRequiredRoles(
  userRoles: readonly DSSRole[],
  required: readonly DSSRole[],
  match: RoleMatch = 'any',
): boolean {
  return match === 'all' ? hasAllRoles(userRoles, required) : hasAnyRole(userRoles, required);
}
