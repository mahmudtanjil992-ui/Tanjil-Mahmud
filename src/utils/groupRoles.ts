import type { Group, MemberRole, PlatformAdminStatus } from '../types/fundmate';

export const FIRST_GROUP_NAME = 'FundMate Main Group';
export const DEFAULT_GROUP_CURRENCY = 'BDT';

export const DEFAULT_PLATFORM_ADMIN_STATUS: PlatformAdminStatus = {
  user_id: null,
  is_super_admin: false,
  is_primary: false,
  role: null,
  is_active: false,
  granted_at: null,
  verified_by: 'unverified',
  verification_state: 'verified',
  verification_error: null,
};

/**
 * Resolves the user's effective role in a group.
 * If the user is the group creator (`groups.created_by === userId`), they are always
 * recognized as `'owner'` ("Owner & Admin") immediately—even if a database check
 * constraint required storing `'admin'` in `group_members.role`.
 */
export function resolveEffectiveMemberRole(
  groupCreatedBy: string | null | undefined,
  userId: string | null | undefined,
  storedRole?: MemberRole | string | null
): MemberRole {
  if (groupCreatedBy && userId && groupCreatedBy === userId) {
    return 'owner';
  }
  if (
    storedRole === 'owner' ||
    storedRole === 'admin' ||
    storedRole === 'treasurer' ||
    storedRole === 'member'
  ) {
    return storedRole;
  }
  return 'member';
}

export function isGroupAdminRole(
  groupCreatedBy: string | null | undefined,
  userId: string | null | undefined,
  storedRole?: MemberRole | string | null
): boolean {
  const effective = resolveEffectiveMemberRole(groupCreatedBy, userId, storedRole);
  return effective === 'owner' || effective === 'admin';
}

export function canApproveRole(
  groupCreatedBy: string | null | undefined,
  userId: string | null | undefined,
  storedRole?: MemberRole | string | null
): boolean {
  const effective = resolveEffectiveMemberRole(groupCreatedBy, userId, storedRole);
  return effective === 'owner' || effective === 'admin' || effective === 'treasurer';
}

/**
 * Strictly parses server-side `get_my_platform_admin_status()` RPC responses.
 * Fails closed on null, missing fields, inactive status, or user_id mismatch.
 */
export function parsePlatformAdminRpcPayload(
  payload: unknown,
  authenticatedUserId: string | null | undefined
): PlatformAdminStatus {
  if (!authenticatedUserId || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ...DEFAULT_PLATFORM_ADMIN_STATUS,
      user_id: authenticatedUserId ?? null,
      verified_by: 'unverified',
      verification_state: 'error',
      verification_error: 'Invalid RPC response payload.',
    };
  }
  const raw = payload as Record<string, unknown>;
  if (raw.user_id !== authenticatedUserId) {
    return {
      ...DEFAULT_PLATFORM_ADMIN_STATUS,
      user_id: authenticatedUserId,
      verified_by: 'unverified',
      verification_state: 'error',
      verification_error: 'Authenticated user mismatch in Admin RPC payload.',
    };
  }

  const isVerifiedSuper =
    raw.is_super_admin === true &&
    raw.is_active === true &&
    raw.role === 'super_admin';

  if (!isVerifiedSuper) {
    return {
      user_id: authenticatedUserId,
      is_super_admin: false,
      is_primary: false,
      role: null,
      is_active: false,
      granted_at: null,
      verified_by: 'rpc',
      verification_state: 'verified',
      verification_error: null,
    };
  }

  return {
    user_id: authenticatedUserId,
    is_super_admin: true,
    is_primary: raw.is_primary === true,
    role: 'super_admin',
    is_active: true,
    granted_at: typeof raw.granted_at === 'string' ? raw.granted_at : null,
    verified_by: 'rpc',
    verification_state: 'verified',
    verification_error: null,
  };
}

export function isVerifiedSuperAdmin(
  status?: PlatformAdminStatus | null,
  expectedUserId?: string | null
): boolean {
  return Boolean(
    status &&
      typeof expectedUserId === 'string' &&
      expectedUserId.trim().length > 0 &&
      status.user_id === expectedUserId &&
      status.is_super_admin === true &&
      status.is_active === true &&
      status.role === 'super_admin' &&
      status.verified_by === 'rpc' &&
      status.verification_state !== 'loading' &&
      status.verification_state !== 'error'
  );
}

export function canAccessAdminConsole(
  canApproveGroup: boolean,
  platformAdminStatus?: PlatformAdminStatus | null,
  expectedUserId?: string | null
): boolean {
  return canApproveGroup || isVerifiedSuperAdmin(platformAdminStatus, expectedUserId);
}

/**
 * Finds an existing group with the same name (case-insensitive) to prevent duplicate creation.
 */
export function findExistingGroupByName(
  groups: Group[],
  name: string,
  preferredCreatorId?: string
): Group | null {
  const target = name.trim().toLowerCase();
  if (!target) return null;

  const matches = groups.filter((g) => g.name.trim().toLowerCase() === target);
  if (matches.length === 0) return null;

  if (preferredCreatorId) {
    const owned = matches.find((g) => g.created_by === preferredCreatorId);
    if (owned) return owned;
  }

  return matches[0];
}
