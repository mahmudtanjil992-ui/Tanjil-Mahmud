import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  canAccessAdminConsole,
  canApproveRole,
  findExistingGroupByName,
  FIRST_GROUP_NAME,
  isGroupAdminRole,
  isVerifiedSuperAdmin,
  parsePlatformAdminRpcPayload,
  resolveEffectiveMemberRole,
} from './groupRoles';
import { formatSupabaseError } from './supabaseError';
import { createGroup, ensureFirstFundMateGroup, fetchPlatformAdminStatus } from '../services/fundmateApi';
import type { Group } from '../types/fundmate';

test('resolveEffectiveMemberRole recognizes group creator as owner immediately', () => {
  assert.equal(resolveEffectiveMemberRole('user-1', 'user-1', 'owner'), 'owner');
  assert.equal(resolveEffectiveMemberRole('user-1', 'user-1', 'admin'), 'owner');
  assert.equal(resolveEffectiveMemberRole('user-1', 'user-1', 'member'), 'owner');
  assert.equal(resolveEffectiveMemberRole('user-1', 'user-1', null), 'owner');
});

test('resolveEffectiveMemberRole preserves assigned role for non-creators', () => {
  assert.equal(resolveEffectiveMemberRole('user-1', 'user-2', 'admin'), 'admin');
  assert.equal(resolveEffectiveMemberRole('user-1', 'user-2', 'treasurer'), 'treasurer');
  assert.equal(resolveEffectiveMemberRole('user-1', 'user-2', 'member'), 'member');
  assert.equal(resolveEffectiveMemberRole('user-1', 'user-2', null), 'member');
});

test('isGroupAdminRole and canApproveRole grant privileges to creator and admin roles', () => {
  assert.equal(isGroupAdminRole('user-1', 'user-1', 'admin'), true);
  assert.equal(canApproveRole('user-1', 'user-1', 'admin'), true);
  assert.equal(isGroupAdminRole('user-1', 'user-2', 'treasurer'), false);
  assert.equal(canApproveRole('user-1', 'user-2', 'treasurer'), true);
  assert.equal(isGroupAdminRole('user-1', 'user-2', 'member'), false);
  assert.equal(canApproveRole('user-1', 'user-2', 'member'), false);
});

test('findExistingGroupByName matches case-insensitively to prevent duplicates', () => {
  const groups: Group[] = [
    {
      id: 'g-1',
      name: 'FundMate Main Group',
      description: null,
      invite_code: null,
      currency: 'BDT',
      timezone: 'Asia/Dhaka',
      created_by: 'user-1',
      created_at: '2026-01-01T00:00:00Z',
    },
  ];
  assert.equal(findExistingGroupByName(groups, '  fundmate main group  ', 'user-1')?.id, 'g-1');
  assert.equal(findExistingGroupByName(groups, 'Other Group', 'user-1'), null);
});

test('formatSupabaseError reports exact RLS error message instead of hiding it', () => {
  const exact = formatSupabaseError(
    {
      code: '42501',
      message: 'new row violates row-level security policy for table "groups"',
      details: 'Failing row contains (user-1)',
    },
    'en'
  );
  assert.match(exact, /42501/);
  assert.match(exact, /new row violates row-level security policy for table "groups"/);
  assert.match(exact, /Failing row contains \(user-1\)/);
});

function createMockSupabase(options: {
  userId: string;
  initialGroups?: Record<string, unknown>[];
  initialMembers?: Record<string, unknown>[];
  rpcError?: { code?: string; message: string } | null;
  memberInsertRoleConstraint?: boolean;
  memberInsertRlsError?: { code?: string; message: string } | null;
}) {
  const groups = [...(options.initialGroups || [])];
  const members = [...(options.initialMembers || [])];
  let rpcCalls = 0;

  const client = {
    auth: {
      async getSession() {
        return {
          data: { session: options.userId ? { user: { id: options.userId } } : null },
          error: null,
        };
      },
    },
    async rpc(fnName: string, args: Record<string, unknown>) {
      if (fnName === 'create_group') {
        rpcCalls += 1;
        if (options.rpcError) {
          return { data: null, error: options.rpcError };
        }
        const created = {
          id: `grp-${groups.length + 1}`,
          name: String(args._name),
          currency: 'BDT',
          created_by: options.userId,
          created_at: '2026-12-10T15:00:00Z',
        };
        groups.push(created);
        return { data: created.id, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    },
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let pendingInsert: Record<string, unknown> | null = null;
      let pendingUpdate: Record<string, unknown> | null = null;

      const execSelect = () => {
        const source = table === 'groups' ? groups : table === 'group_members' ? members : [];
        return source.filter((row) => filters.every((fn) => fn(row)));
      };

      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((row) => row[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          filters.push((row) => vals.includes(row[col]));
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        insert(payload: Record<string, unknown>) {
          pendingInsert = payload;
          return builder;
        },
        update(payload: Record<string, unknown>) {
          pendingUpdate = payload;
          return builder;
        },
        async maybeSingle() {
          const rows = execSelect();
          return { data: rows[0] ?? null, error: null };
        },
        async single() {
          if (pendingInsert && table === 'group_members') {
            if (options.memberInsertRlsError) {
              return { data: null, error: options.memberInsertRlsError };
            }
            if (options.memberInsertRoleConstraint && pendingInsert.role === 'owner') {
              return {
                data: null,
                error: {
                  code: '23514',
                  message: 'new row for relation "group_members" violates check constraint "group_members_role_check"',
                },
              };
            }
            const inserted = {
              id: `mem-${members.length + 1}`,
              joined_at: '2026-12-10T15:00:00Z',
              ...pendingInsert,
            };
            members.push(inserted);
            return { data: inserted, error: null };
          }
          if (pendingUpdate) {
            const rows = execSelect();
            if (rows[0]) Object.assign(rows[0], pendingUpdate);
            return { data: rows[0] ?? null, error: null };
          }
          const rows = execSelect();
          return { data: rows[0] ?? null, error: null };
        },
        then(resolve: (res: { data: unknown; error: null }) => void) {
          resolve({ data: execSelect(), error: null });
        },
      };
      return builder;
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    getGroups: () => groups,
    getMembers: () => members,
    getRpcCalls: () => rpcCalls,
  };
}

test('ensureFirstFundMateGroup creates FundMate Main Group via create_group RPC with BDT and owner membership', async () => {
  const mock = createMockSupabase({ userId: 'user-auth-1' });

  const first = await ensureFirstFundMateGroup(mock.client, 'user-auth-1');
  assert.equal(first.created, true);
  assert.equal(first.group.name, FIRST_GROUP_NAME);
  assert.equal(first.group.currency, 'BDT');
  assert.equal(first.group.created_by, 'user-auth-1');
  assert.equal(mock.getRpcCalls(), 1);
  assert.equal(mock.getMembers().length, 1);
  assert.equal(mock.getMembers()[0].role, 'owner');
  assert.equal(mock.getMembers()[0].status, 'active');

  // Calling again does not create duplicate groups
  const second = await ensureFirstFundMateGroup(mock.client, 'user-auth-1');
  assert.equal(second.created, false);
  assert.equal(mock.getGroups().length, 1);
  assert.equal(mock.getRpcCalls(), 1);
});

test('createGroup falls back to admin role on 23514 constraint while creator still resolves to owner', async () => {
  const mock = createMockSupabase({
    userId: 'user-auth-2',
    memberInsertRoleConstraint: true,
  });

  const group = await createGroup(mock.client, {
    name: FIRST_GROUP_NAME,
    userId: 'user-auth-2',
  });

  assert.equal(group.name, FIRST_GROUP_NAME);
  assert.equal(mock.getMembers().length, 1);
  assert.equal(mock.getMembers()[0].role, 'admin');
  assert.equal(mock.getMembers()[0].status, 'active');
  assert.equal(
    resolveEffectiveMemberRole(group.created_by, 'user-auth-2', mock.getMembers()[0].role as string),
    'owner'
  );
});

test('createGroup reports exact RLS error without bypassing security when RPC or membership fails', async () => {
  const rpcBlocked = createMockSupabase({
    userId: 'user-auth-3',
    rpcError: {
      code: '42501',
      message: 'new row violates row-level security policy for table "groups"',
    },
  });

  await assert.rejects(
    () => createGroup(rpcBlocked.client, { name: FIRST_GROUP_NAME, userId: 'user-auth-3' }),
    (err: { code?: string; message?: string }) =>
      err.code === '42501' && (err.message || '').includes('row-level security policy for table "groups"')
  );

  const memberBlocked = createMockSupabase({
    userId: 'user-auth-4',
    memberInsertRlsError: {
      code: '42501',
      message: 'new row violates row-level security policy for table "group_members"',
    },
  });

  await assert.rejects(
    () => createGroup(memberBlocked.client, { name: FIRST_GROUP_NAME, userId: 'user-auth-4' }),
    (err: { code?: string; message?: string }) =>
      err.code === '42501' && (err.message || '').includes('row-level security policy for table "group_members"')
  );
});

test('parsePlatformAdminRpcPayload verifies exact auth user_id, role, and active state', () => {
  const valid = parsePlatformAdminRpcPayload(
    {
      user_id: 'uid-primary-1',
      is_super_admin: true,
      is_primary: true,
      role: 'super_admin',
      is_active: true,
      granted_at: '2026-12-10T10:00:00Z',
    },
    'uid-primary-1'
  );
  assert.equal(valid.is_super_admin, true);
  assert.equal(valid.is_primary, true);
  assert.equal(valid.role, 'super_admin');
  assert.equal(valid.verified_by, 'rpc');
  assert.equal(isVerifiedSuperAdmin(valid, 'uid-primary-1'), true);
  assert.equal(isVerifiedSuperAdmin(valid, null), false);
  assert.equal(isVerifiedSuperAdmin(valid, ''), false);
  assert.equal(isVerifiedSuperAdmin(valid), false);

  // Fails closed if user_id does not match authenticated session
  const mismatched = parsePlatformAdminRpcPayload(
    {
      user_id: 'uid-primary-1',
      is_super_admin: true,
      is_primary: true,
      role: 'super_admin',
      is_active: true,
    },
    'uid-attacker-2'
  );
  assert.equal(mismatched.is_super_admin, false);
  assert.equal(isVerifiedSuperAdmin(mismatched, 'uid-attacker-2'), false);

  // Fails closed if inactive or role tampered
  const inactive = parsePlatformAdminRpcPayload(
    {
      user_id: 'uid-primary-1',
      is_super_admin: true,
      is_primary: true,
      role: 'super_admin',
      is_active: false,
    },
    'uid-primary-1'
  );
  assert.equal(inactive.is_super_admin, false);
});

test('isVerifiedSuperAdmin enforces RPC verification and user_id match', () => {
  const verifiedRpc = {
    user_id: 'uid-1',
    is_super_admin: true,
    is_primary: true,
    role: 'super_admin' as const,
    is_active: true,
    granted_at: null,
    verified_by: 'rpc' as const,
  };
  assert.equal(isVerifiedSuperAdmin(verifiedRpc, 'uid-1'), true);
  assert.equal(isVerifiedSuperAdmin(verifiedRpc, 'uid-other'), false);
  assert.equal(isVerifiedSuperAdmin(verifiedRpc, null), false);
  assert.equal(isVerifiedSuperAdmin(verifiedRpc, ''), false);
  assert.equal(canAccessAdminConsole(false, verifiedRpc, 'uid-other'), false);
  assert.equal(canAccessAdminConsole(false, verifiedRpc, 'uid-1'), true);

  const spoofedUnverified = {
    ...verifiedRpc,
    verified_by: 'unverified' as const,
  };
  assert.equal(isVerifiedSuperAdmin(spoofedUnverified, 'uid-1'), false);
  assert.equal(canAccessAdminConsole(false, spoofedUnverified, 'uid-1'), false);
  assert.equal(canAccessAdminConsole(true, spoofedUnverified, 'uid-1'), true);

  const loadingStatus = {
    ...verifiedRpc,
    verification_state: 'loading' as const,
  };
  assert.equal(isVerifiedSuperAdmin(loadingStatus, 'uid-1'), false);

  const errorStatus = {
    ...verifiedRpc,
    verification_state: 'error' as const,
  };
  assert.equal(isVerifiedSuperAdmin(errorStatus, 'uid-1'), false);
});

test('fetchPlatformAdminStatus uses get_my_platform_admin_status RPC only and fails closed on any RPC failure', async () => {
  const rpcVerifiedClient = {
    auth: {
      async getSession() {
        return {
          data: { session: { user: { id: 'uid-super', email: 'mahmudulhasantanjil12@gmail.com' } } },
          error: null,
        };
      },
    },
    async rpc(fnName: string) {
      if (fnName === 'get_my_platform_admin_status') {
        return {
          data: {
            user_id: 'uid-super',
            is_super_admin: true,
            is_primary: true,
            role: 'super_admin',
            is_active: true,
            granted_at: '2026-12-10T10:00:00Z',
          },
          error: null,
        };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    },
  } as unknown as SupabaseClient;

  const verified = await fetchPlatformAdminStatus(rpcVerifiedClient, 'uid-super');
  assert.equal(verified.is_super_admin, true);
  assert.equal(verified.is_primary, true);
  assert.equal(verified.verified_by, 'rpc');
  assert.equal(verified.verification_state, 'verified');

  // Normal authenticated user verified as non-admin by RPC
  const normalUserClient = {
    auth: {
      async getSession() {
        return {
          data: { session: { user: { id: 'uid-normal', email: 'member@example.com' } } },
          error: null,
        };
      },
    },
    async rpc(fnName: string) {
      if (fnName === 'get_my_platform_admin_status') {
        return {
          data: {
            user_id: 'uid-normal',
            is_super_admin: false,
            is_primary: false,
            role: null,
            is_active: false,
            granted_at: null,
          },
          error: null,
        };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    },
  } as unknown as SupabaseClient;

  const normal = await fetchPlatformAdminStatus(normalUserClient, 'uid-normal');
  assert.equal(normal.is_super_admin, false);
  assert.equal(normal.verified_by, 'rpc');
  assert.equal(normal.verification_state, 'verified');
  assert.equal(isVerifiedSuperAdmin(normal, 'uid-normal'), false);
  assert.equal(canAccessAdminConsole(false, normal, 'uid-normal'), false);

  // Must fail closed if get_my_platform_admin_status RPC fails—even if platform_admins table or email would match
  let tableQueried = false;
  const rpcFailedClient = {
    auth: {
      async getSession() {
        return {
          data: { session: { user: { id: 'uid-super', email: 'mahmudulhasantanjil12@gmail.com' } } },
          error: null,
        };
      },
    },
    async rpc() {
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    },
    from() {
      tableQueried = true;
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => ({
          data: {
            user_id: 'uid-super',
            role: 'super_admin',
            is_primary: true,
            is_active: true,
            created_at: '2026-12-10T10:00:00Z',
          },
          error: null,
        }),
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  const unverified = await fetchPlatformAdminStatus(rpcFailedClient, 'uid-super');
  assert.equal(tableQueried, false);
  assert.equal(unverified.is_super_admin, false);
  assert.equal(unverified.is_primary, false);
  assert.equal(unverified.verified_by, 'unverified');
  assert.equal(unverified.verification_state, 'error');

  // Also fail closed when RPC returns a server error (e.g. 42501)
  const rpcDeniedClient = {
    auth: {
      async getSession() {
        return {
          data: { session: { user: { id: 'uid-super', email: 'mahmudulhasantanjil12@gmail.com' } } },
          error: null,
        };
      },
    },
    async rpc() {
      return { data: null, error: { code: '42501', message: 'permission denied' } };
    },
  } as unknown as SupabaseClient;

  const denied = await fetchPlatformAdminStatus(rpcDeniedClient, 'uid-super');
  assert.equal(denied.is_super_admin, false);
  assert.equal(denied.verified_by, 'unverified');
  assert.equal(denied.verification_state, 'error');

  // Must fail closed on expectedUserId vs session mismatch
  const mismatchedSession = await fetchPlatformAdminStatus(rpcVerifiedClient, 'uid-other');
  assert.equal(mismatchedSession.is_super_admin, false);
  assert.equal(mismatchedSession.verified_by, 'unverified');
  assert.equal(mismatchedSession.verification_state, 'error');

  // Must fail closed on anonymous session
  const anonSessionClient = {
    auth: {
      async getSession() {
        return {
          data: { session: { user: { id: 'uid-anon', is_anonymous: true } } },
          error: null,
        };
      },
    },
    async rpc() {
      return { data: { user_id: 'uid-anon', is_super_admin: true, is_primary: true, role: 'super_admin', is_active: true }, error: null };
    },
  } as unknown as SupabaseClient;

  const anonRes = await fetchPlatformAdminStatus(anonSessionClient, 'uid-anon');
  assert.equal(anonRes.is_super_admin, false);
  assert.equal(anonRes.verified_by, 'unverified');
  assert.equal(anonRes.verification_state, 'error');
});
