import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type {
  Account,
  AccountType,
  AuditLogEntry,
  Business,
  BusinessTransaction,
  Group,
  GroupJoinRequest,
  GroupMember,
  Loan,
  LoanDirection,
  LoanPayment,
  LoanStatus,
  MemberRole,
  NotificationItem,
  PlatformAccountRow,
  PlatformActivityLogs,
  PlatformAdminRow,
  PlatformAdminStatus,
  PlatformFinancialActivity,
  PlatformGroupRow,
  PlatformOverview,
  PlatformUserRow,
  Profile,
  SavingsContribution,
  SavingsGoal,
  Transaction,
  TransactionType,
} from '../types/fundmate';
import { isUuid } from '../utils/formatters';
import {
  DEFAULT_GROUP_CURRENCY,
  DEFAULT_PLATFORM_ADMIN_STATUS,
  findExistingGroupByName,
  FIRST_GROUP_NAME,
  parsePlatformAdminRpcPayload,
} from '../utils/groupRoles';
import {
  buildLoanDescription,
  computeSavingsTotalsByGoal,
  parseCombinedDescription,
  parseLoanDescription,
} from '../utils/ledgerMappers';

function assertClient(client: SupabaseClient | null): SupabaseClient {
  if (!client) {
    throw new Error('Supabase client is not configured.');
  }
  return client;
}

interface SafeQueryResult<T> {
  data: T[];
  error: { message: string; code?: string; table: string } | null;
  missingTable?: boolean;
}

const missingOptionalTables = new Set<string>();

export function resetOptionalTableCache(): void {
  missingOptionalTables.clear();
}

export function getMissingOptionalTables(): string[] {
  return Array.from(missingOptionalTables);
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  return code === 'PGRST205' || code === '42P01' || msg.includes('could not find the table');
}

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') && msg.includes('does not exist')) ||
    (msg.includes('could not find the') && msg.includes('column'))
  );
}

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  return code === 'PGRST202' || msg.includes('could not find the function');
}

async function safeListQuery<T>(
  table: string,
  exec: () => PromiseLike<{ data: unknown[] | null; error: { message: string; code?: string } | null }>
): Promise<SafeQueryResult<T>> {
  if (missingOptionalTables.has(table)) {
    return { data: [], error: null, missingTable: true };
  }
  try {
    const { data, error } = await exec();
    if (error) {
      if (isMissingTableError(error)) {
        missingOptionalTables.add(table);
        return { data: [], error: null, missingTable: true };
      }
      console.warn(`[FundMate Query Warning] table="${table}"`, {
        code: error.code || null,
        message: error.message,
      });
      return { data: [], error: { table, code: error.code, message: error.message } };
    }
    return { data: (data || []) as T[], error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[FundMate Query Exception] table="${table}"`, { message });
    return { data: [], error: { table, message } };
  }
}

function sortByDateDesc<T>(items: T[], getKey: (item: T) => string | undefined | null): T[] {
  return [...items].sort((a, b) => {
    const ka = getKey(a) || '';
    const kb = getKey(b) || '';
    return kb.localeCompare(ka);
  });
}

function sortByDateAsc<T>(items: T[], getKey: (item: T) => string | undefined | null): T[] {
  return [...items].sort((a, b) => {
    const ka = getKey(a) || '';
    const kb = getKey(b) || '';
    return ka.localeCompare(kb);
  });
}

export async function fetchUserProfile(client: SupabaseClient, userId: string): Promise<Profile | null> {
  const { data, error } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) {
    console.warn('[FundMate Profile Warning]', { code: error.code || null, message: error.message });
    return null;
  }
  return data as Profile | null;
}

/**
 * Verifies platform Super Admin identity strictly via `get_my_platform_admin_status()` RPC.
 * Never falls back to direct table reads or client-side email matching, and always fails closed on error.
 */
export async function fetchPlatformAdminStatus(
  client: SupabaseClient,
  expectedUserId?: string
): Promise<PlatformAdminStatus> {
  try {
    const { data: sessionData, error: sessionErr } = await client.auth.getSession();
    if (sessionErr) throw sessionErr;
    const sessionUser = sessionData.session?.user;
    if (!sessionUser?.id) {
      throw new Error('No active Supabase authenticated session found. Please sign in first.');
    }
    if ((sessionUser as { is_anonymous?: boolean }).is_anonymous === true) {
      throw new Error('Anonymous sessions are not eligible for platform admin verification.');
    }
    if (expectedUserId !== undefined && expectedUserId !== sessionUser.id) {
      throw new Error('Authenticated session user mismatch.');
    }
    const authUserId = sessionUser.id;

    const rpcRes = await client.rpc('get_my_platform_admin_status');
    if (rpcRes.error) {
      if (!isMissingRpcError(rpcRes.error)) {
        console.warn('[FundMate Platform Admin RPC Warning]', {
          code: rpcRes.error.code || null,
          message: rpcRes.error.message,
        });
      }
      return {
        ...DEFAULT_PLATFORM_ADMIN_STATUS,
        user_id: authUserId,
        verified_by: 'unverified',
        verification_state: 'error',
        verification_error: rpcRes.error.message || 'Admin verification RPC failed.',
      };
    }

    return parsePlatformAdminRpcPayload(rpcRes.data, authUserId);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[FundMate Platform Admin Exception]', { message });
    return {
      ...DEFAULT_PLATFORM_ADMIN_STATUS,
      user_id: expectedUserId ?? null,
      verified_by: 'unverified',
      verification_state: 'error',
      verification_error: message,
    };
  }
}

export async function upsertUserProfile(
  client: SupabaseClient,
  profile: {
    id: string;
    full_name?: string | null;
    phone?: string | null;
  }
): Promise<Profile> {
  const { data, error } = await client
    .from('profiles')
    .upsert(
      {
        id: profile.id,
        full_name: profile.full_name ?? null,
        phone: profile.phone ?? null,
      },
      { onConflict: 'id' }
    )
    .select('id, full_name, phone, created_at')
    .single();
  if (error) throw error;
  return data as Profile;
}

function normalizeGroupRow(raw: Record<string, unknown>): Group {
  return {
    id: String(raw.id),
    name: String(raw.name || ''),
    description: (raw.description as string | null | undefined) ?? null,
    invite_code: (raw.invite_code as string | null | undefined) ?? null,
    currency: String(raw.currency || 'BDT'),
    timezone: String(raw.timezone || 'Asia/Dhaka'),
    created_by: String(raw.created_by || ''),
    created_at: String(raw.created_at || new Date().toISOString()),
  };
}

export async function fetchUserGroups(client: SupabaseClient, userId: string): Promise<{
  groups: Group[];
  memberships: GroupMember[];
  memberError?: { message: string; code?: string } | null;
}> {
  const [memberRes, createdGroupsRes] = await Promise.all([
    client.from('group_members').select('*').eq('user_id', userId),
    safeListQuery<Record<string, unknown>>('groups', () =>
      client.from('groups').select('*').eq('created_by', userId)
    ),
  ]);

  const memberships = (memberRes.error ? [] : memberRes.data || []) as GroupMember[];
  const createdGroupRows = createdGroupsRes.data.map(normalizeGroupRow);

  if (memberRes.error && createdGroupRows.length === 0) {
    throw memberRes.error;
  }

  const groupIds = Array.from(
    new Set([
      ...memberships.map((m) => m.group_id).filter(Boolean),
      ...createdGroupRows.map((g) => g.id).filter(Boolean),
    ])
  );

  if (groupIds.length === 0) {
    return { groups: [], memberships, memberError: memberRes.error };
  }

  const { data: groupRows, error: groupErr } = await client
    .from('groups')
    .select('*')
    .in('id', groupIds);

  if (groupErr) {
    if (createdGroupRows.length > 0) {
      const mergedMemberships = [...memberships];
      for (const g of createdGroupRows) {
        if (!mergedMemberships.some((m) => m.group_id === g.id)) {
          mergedMemberships.push({
            id: `owner-${g.id}`,
            group_id: g.id,
            user_id: userId,
            role: 'owner',
            status: 'active',
            joined_at: g.created_at,
          });
        }
      }
      return { groups: createdGroupRows, memberships: mergedMemberships, memberError: memberRes.error };
    }
    throw groupErr;
  }

  const groups = ((groupRows || []) as Record<string, unknown>[]).map(normalizeGroupRow);
  const mergedMemberships = [...memberships];
  for (const g of groups) {
    if (g.created_by === userId && !mergedMemberships.some((m) => m.group_id === g.id)) {
      mergedMemberships.push({
        id: `owner-${g.id}`,
        group_id: g.id,
        user_id: userId,
        role: 'owner',
        status: 'active',
        joined_at: g.created_at,
      });
    }
  }

  return {
    groups,
    memberships: mergedMemberships,
    memberError: memberRes.error,
  };
}

export async function fetchMyJoinRequests(client: SupabaseClient, userId: string): Promise<GroupJoinRequest[]> {
  const reqRes = await safeListQuery<GroupJoinRequest>('group_join_requests', () =>
    client.from('group_join_requests').select('*').eq('user_id', userId)
  );
  if (reqRes.error || reqRes.data.length === 0) {
    return [];
  }

  const groupIds = Array.from(new Set(reqRes.data.map((r) => r.group_id).filter(Boolean)));
  const groupMap = new Map<string, Pick<Group, 'id' | 'name' | 'invite_code'>>();

  if (groupIds.length > 0) {
    const grpRes = await safeListQuery<Record<string, unknown>>('groups', () =>
      client.from('groups').select('id, name').in('id', groupIds)
    );
    for (const g of grpRes.data) {
      groupMap.set(String(g.id), {
        id: String(g.id),
        name: String(g.name || ''),
        invite_code: (g.invite_code as string | null | undefined) ?? null,
      });
    }
  }

  return sortByDateDesc(
    reqRes.data.map((r) => ({
      ...r,
      group: groupMap.get(r.group_id) || null,
    })),
    (r) => r.created_at
  );
}

function isRoleCheckConstraintError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  if (code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
    return false;
  }
  return (
    code === '23514' ||
    code === '22P02' ||
    msg.includes('group_members_role_check') ||
    (msg.includes('check constraint') && msg.includes('role')) ||
    (msg.includes('invalid input value for enum') && msg.includes('role'))
  );
}

async function resolveAuthenticatedUserId(client: SupabaseClient, expectedUserId?: string): Promise<string> {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const sessionUserId = data.session?.user?.id;
  if (!sessionUserId) {
    throw new Error('No active Supabase authenticated session found. Please sign in first.');
  }
  if (expectedUserId && expectedUserId !== sessionUserId) {
    return sessionUserId;
  }
  return sessionUserId;
}

async function ensureCreatorAdminMembership(
  client: SupabaseClient,
  groupId: string,
  userId: string
): Promise<GroupMember> {
  const { data: existingMember, error: lookupErr } = await client
    .from('group_members')
    .select('*')
    .eq('group_id', groupId)
    .eq('user_id', userId)
    .maybeSingle();

  if (lookupErr) {
    throw lookupErr;
  }

  if (existingMember) {
    const member = existingMember as GroupMember;
    const isPrivileged = member.role === 'owner' || member.role === 'admin';
    const isActive = !member.status || member.status === 'active';
    if (isPrivileged && isActive) {
      return {
        ...member,
        status: 'active',
      };
    }

    const ownerUpdate = await client
      .from('group_members')
      .update({ role: 'owner', status: 'active' })
      .eq('id', member.id)
      .select('*')
      .single();

    if (!ownerUpdate.error && ownerUpdate.data) {
      return ownerUpdate.data as GroupMember;
    }

    if (ownerUpdate.error && isRoleCheckConstraintError(ownerUpdate.error)) {
      const adminUpdate = await client
        .from('group_members')
        .update({ role: 'admin', status: 'active' })
        .eq('id', member.id)
        .select('*')
        .single();
      if (adminUpdate.error) throw adminUpdate.error;
      return adminUpdate.data as GroupMember;
    }

    if (ownerUpdate.error) {
      throw ownerUpdate.error;
    }
  }

  const ownerAttempt = await client
    .from('group_members')
    .insert({
      group_id: groupId,
      user_id: userId,
      role: 'owner',
      status: 'active',
    })
    .select('*')
    .single();

  if (!ownerAttempt.error && ownerAttempt.data) {
    return ownerAttempt.data as GroupMember;
  }

  if (ownerAttempt.error && isRoleCheckConstraintError(ownerAttempt.error)) {
    const adminAttempt = await client
      .from('group_members')
      .insert({
        group_id: groupId,
        user_id: userId,
        role: 'admin',
        status: 'active',
      })
      .select('*')
      .single();
    if (adminAttempt.error) {
      throw adminAttempt.error;
    }
    return adminAttempt.data as GroupMember;
  }

  if (ownerAttempt.error) {
    throw ownerAttempt.error;
  }

  throw new Error('Unable to create active owner/admin group membership.');
}

async function ensureGroupCurrencyBdt(
  client: SupabaseClient,
  rawGroup: Record<string, unknown>,
  userId: string
): Promise<Group> {
  const normalized = normalizeGroupRow(rawGroup);
  const rawCurrency = typeof rawGroup.currency === 'string' ? rawGroup.currency.trim().toUpperCase() : '';
  if (rawCurrency === DEFAULT_GROUP_CURRENCY) {
    return normalized;
  }

  if (normalized.created_by === userId) {
    const { data: updated, error } = await client
      .from('groups')
      .update({ currency: DEFAULT_GROUP_CURRENCY })
      .eq('id', normalized.id)
      .select('*')
      .single();
    if (error) throw error;
    return normalizeGroupRow(updated as Record<string, unknown>);
  }

  return normalized;
}

export async function createGroup(
  client: SupabaseClient,
  params: {
    name: string;
    description?: string;
    userId: string;
  }
): Promise<Group> {
  const cleanName = params.name.trim();
  if (!cleanName) {
    throw new Error('Group name is required.');
  }

  const authUserId = await resolveAuthenticatedUserId(client, params.userId);

  // Prevent duplicate groups with the same name for this user
  const existingData = await fetchUserGroups(client, authUserId);
  const duplicate = findExistingGroupByName(existingData.groups, cleanName, authUserId);
  if (duplicate) {
    await ensureCreatorAdminMembership(client, duplicate.id, authUserId);
    return duplicate;
  }

  // 1. Use the existing atomic Postgres RPC: public.create_group(_name)
  const rpcAttempt = await client.rpc('create_group', {
    _name: cleanName,
  });

  if (!rpcAttempt.error) {
    let rawResolved: Record<string, unknown> | null = null;
    const payload = rpcAttempt.data as unknown;

    if (typeof payload === 'string') {
      const { data: fetched, error: fetchErr } = await client
        .from('groups')
        .select('*')
        .eq('id', payload)
        .maybeSingle();
      if (fetchErr) throw fetchErr;
      if (fetched) rawResolved = fetched as Record<string, unknown>;
    } else if (Array.isArray(payload) && payload.length > 0) {
      const first = payload[0] as Record<string, unknown>;
      if (first?.id) rawResolved = first;
    } else if (payload && typeof payload === 'object' && 'id' in (payload as Record<string, unknown>)) {
      rawResolved = payload as Record<string, unknown>;
    }

    if (!rawResolved) {
      const { data: latest, error: latestErr } = await client
        .from('groups')
        .select('*')
        .eq('created_by', authUserId)
        .eq('name', cleanName)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latestErr) throw latestErr;
      if (latest) rawResolved = latest as Record<string, unknown>;
    }

    if (rawResolved) {
      const groupWithCurrency = await ensureGroupCurrencyBdt(client, rawResolved, authUserId);
      await ensureCreatorAdminMembership(client, groupWithCurrency.id, authUserId);
      return groupWithCurrency;
    }

    // RPC succeeded — never fall through to a second insert that could create a duplicate group.
    const postRpcGroups = await fetchUserGroups(client, authUserId);
    const matchedPostRpc = findExistingGroupByName(postRpcGroups.groups, cleanName, authUserId);
    if (matchedPostRpc) {
      const groupWithCurrency = await ensureGroupCurrencyBdt(
        client,
        matchedPostRpc as unknown as Record<string, unknown>,
        authUserId
      );
      await ensureCreatorAdminMembership(client, groupWithCurrency.id, authUserId);
      return groupWithCurrency;
    }

    throw new Error(
      'public.create_group RPC executed, but the new group could not be read back. Check groups/group_members SELECT RLS policies.'
    );
  } else {
    // Report RLS or permission errors directly; only fall back if the RPC function is absent
    if (!isMissingRpcError(rpcAttempt.error)) {
      throw rpcAttempt.error;
    }
  }

  // 2. Fallback direct insert only when public.create_group(_name) RPC is missing
  const { data: group, error: groupErr } = await client
    .from('groups')
    .insert({
      name: cleanName,
      currency: DEFAULT_GROUP_CURRENCY,
      created_by: authUserId,
    })
    .select('id, name, currency, created_by, created_at')
    .single();

  if (groupErr) throw groupErr;

  const normalized = normalizeGroupRow(group as Record<string, unknown>);
  await ensureCreatorAdminMembership(client, normalized.id, authUserId);
  return normalized;
}

export async function ensureFirstFundMateGroup(
  client: SupabaseClient,
  userId: string
): Promise<{
  group: Group;
  membership: GroupMember | null;
  groups: Group[];
  memberships: GroupMember[];
  created: boolean;
}> {
  const authUserId = await resolveAuthenticatedUserId(client, userId);
  const existing = await fetchUserGroups(client, authUserId);

  if (existing.groups.length > 0) {
    const preferred =
      findExistingGroupByName(existing.groups, FIRST_GROUP_NAME, authUserId) || existing.groups[0];
    const membership =
      existing.memberships.find((m) => m.group_id === preferred.id && m.user_id === authUserId) || null;
    return {
      group: preferred,
      membership,
      groups: existing.groups,
      memberships: existing.memberships,
      created: false,
    };
  }

  const createdGroup = await createGroup(client, {
    name: FIRST_GROUP_NAME,
    userId: authUserId,
  });

  const refreshed = await fetchUserGroups(client, authUserId);
  const resolvedGroup =
    refreshed.groups.find((g) => g.id === createdGroup.id) ||
    findExistingGroupByName(refreshed.groups, FIRST_GROUP_NAME, authUserId) ||
    createdGroup;

  const resolvedGroups =
    refreshed.groups.length > 0 ? refreshed.groups : [resolvedGroup];
  const membership =
    refreshed.memberships.find((m) => m.group_id === resolvedGroup.id && m.user_id === authUserId) || {
      id: `owner-${resolvedGroup.id}`,
      group_id: resolvedGroup.id,
      user_id: authUserId,
      role: 'owner' as MemberRole,
      status: 'active' as const,
      joined_at: resolvedGroup.created_at,
    };

  const resolvedMemberships = refreshed.memberships.some((m) => m.group_id === resolvedGroup.id)
    ? refreshed.memberships
    : [...refreshed.memberships, membership];

  return {
    group: resolvedGroup,
    membership,
    groups: resolvedGroups,
    memberships: resolvedMemberships,
    created: true,
  };
}

export async function submitJoinRequestByCode(
  client: SupabaseClient,
  params: {
    inviteCode: string;
    userId: string;
    message?: string;
  }
): Promise<void> {
  const rawInput = params.inviteCode.trim();
  if (!rawInput) {
    throw new Error('Please enter a Group ID or Invite Code.');
  }

  // 1. Prefer public.group_join_requests workflow when Group ID (UUID) is entered
  if (isUuid(rawInput)) {
    const { error: reqErr } = await client.from('group_join_requests').insert({
      group_id: rawInput,
      user_id: params.userId,
      message: params.message?.trim() || null,
      status: 'pending',
    });

    if (!reqErr) return;

    if (reqErr.code === '23505') {
      throw new Error('You already have a pending join request for this group.');
    }

    if (isMissingTableError(reqErr)) {
      missingOptionalTables.add('group_join_requests');
      // Fallback to direct join RPC only if group_join_requests table is not provisioned yet
      const { error: rpcErr } = await client.rpc('join_group', { _group_id: rawInput });
      if (!rpcErr) return;
      throw rpcErr;
    }

    throw reqErr;
  }

  // 2. Fallback to invite_code lookup + group_join_requests when invite_code exists
  const cleanCode = rawInput.toUpperCase();
  const { data: group, error: lookupErr } = await client
    .from('groups')
    .select('id, name')
    .eq('invite_code', cleanCode)
    .maybeSingle();

  if (lookupErr) {
    if (isMissingColumnError(lookupErr)) {
      throw new Error(
        'Short invite codes are not enabled in this database schema yet. Please paste the full Group ID (UUID) shared by your group admin on the Members page.'
      );
    }
    throw lookupErr;
  }
  if (!group) {
    throw new Error('No group found with that code. Please verify the Group ID with your group administrator.');
  }

  const { error: reqErr } = await client.from('group_join_requests').insert({
    group_id: group.id,
    user_id: params.userId,
    message: params.message?.trim() || null,
    status: 'pending',
  });

  if (reqErr) {
    if (reqErr.code === '23505') {
      throw new Error('You already have a pending join request for this group.');
    }
    if (isMissingTableError(reqErr)) {
      missingOptionalTables.add('group_join_requests');
      throw new Error(
        'Join request table is not provisioned in this database yet. Ask your admin to share the Group ID (UUID) or run the migration SQL.'
      );
    }
    throw reqErr;
  }
}

function mapAccountRow(
  raw: Record<string, unknown>,
  balanceRow?: Record<string, unknown>
): Account {
  const openingBalance = Number(raw.opening_balance ?? balanceRow?.opening_balance ?? 0);
  const currentBalance = Number(balanceRow?.current_balance ?? raw.balance ?? openingBalance);
  const accountNumber =
    (raw.account_number as string | null | undefined) ??
    (raw.account_number_masked as string | null | undefined) ??
    null;
  const holderName =
    (raw.holder_name as string | null | undefined) ??
    (balanceRow?.holder_name as string | null | undefined) ??
    (raw.institution_name as string | null | undefined) ??
    null;

  return {
    id: String(raw.id),
    group_id: String(raw.group_id),
    name: String(raw.name || balanceRow?.account_name || ''),
    account_type: raw.account_type as AccountType,
    account_number: accountNumber,
    holder_name: holderName,
    opening_balance: openingBalance,
    account_number_masked: accountNumber,
    institution_name: holderName,
    balance: Number.isFinite(currentBalance) ? currentBalance : 0,
    is_active: raw.is_active !== false,
    created_by: (raw.created_by as string | undefined) || undefined,
    created_at: String(raw.created_at || new Date().toISOString()),
  };
}

export async function fetchGroupWorkspaceData(
  client: SupabaseClient,
  groupId: string,
  userId: string,
  currentUserEmail?: string
) {
  // Use clean flat table queries to avoid brittle PostgREST FK constraint hints
  // and isolate optional tables so a single failed optional query never breaks the app.
  const [
    accountsRes,
    accountBalancesRes,
    txRes,
    membersRes,
    requestsRes,
    businessesRes,
    bizTxRes,
    savingsRes,
    savingsContribRes,
    loansRes,
    loanPayRes,
    notificationsRes,
    auditLogsRes,
  ] = await Promise.all([
    safeListQuery<Record<string, unknown>>('accounts', () =>
      client.from('accounts').select('*').eq('group_id', groupId)
    ),
    safeListQuery<Record<string, unknown>>('account_balances', () =>
      client.from('account_balances').select('*').eq('group_id', groupId)
    ),
    safeListQuery<Record<string, unknown>>('transactions', () =>
      client.from('transactions').select('*').eq('group_id', groupId).limit(200)
    ),
    safeListQuery<GroupMember>('group_members', () =>
      client.from('group_members').select('*').eq('group_id', groupId)
    ),
    safeListQuery<GroupJoinRequest>('group_join_requests', () =>
      client.from('group_join_requests').select('*').eq('group_id', groupId)
    ),
    safeListQuery<Business>('businesses', () => client.from('businesses').select('*').eq('group_id', groupId)),
    safeListQuery<BusinessTransaction>('business_transactions', () =>
      client.from('business_transactions').select('*').eq('group_id', groupId)
    ),
    safeListQuery<SavingsGoal>('savings_goals', () =>
      client.from('savings_goals').select('*').eq('group_id', groupId)
    ),
    safeListQuery<SavingsContribution>('savings_contributions', () =>
      client.from('savings_contributions').select('*').eq('group_id', groupId).limit(100)
    ),
    safeListQuery<Loan>('loans', () => client.from('loans').select('*').eq('group_id', groupId)),
    safeListQuery<LoanPayment>('loan_payments', () =>
      client.from('loan_payments').select('*').eq('group_id', groupId).limit(100)
    ),
    safeListQuery<Record<string, unknown>>('notifications', () =>
      client.from('notifications').select('*').eq('user_id', userId).limit(50)
    ),
    safeListQuery<AuditLogEntry>('audit_logs', () =>
      client.from('audit_logs').select('*').eq('group_id', groupId).limit(30)
    ),
  ]);

  // Resolve member/requester/creator profiles using only actual columns in public.profiles
  const profileIds = Array.from(
    new Set(
      [
        userId,
        ...membersRes.data.map((m) => m.user_id),
        ...requestsRes.data.map((r) => r.user_id),
        ...txRes.data.map((t) => (t.created_by as string) || (t.submitted_by as string)),
      ].filter(Boolean)
    )
  );

  const profileMap = new Map<string, Profile>();
  if (profileIds.length > 0) {
    const profilesRes = await safeListQuery<Profile>('profiles', () =>
      client.from('profiles').select('id, full_name, phone, created_at').in('id', profileIds)
    );
    for (const p of profilesRes.data) {
      profileMap.set(
        p.id,
        p.id === userId && currentUserEmail ? { ...p, email: currentUserEmail } : p
      );
    }
  }
  if (currentUserEmail && !profileMap.has(userId)) {
    profileMap.set(userId, {
      id: userId,
      full_name: null,
      email: currentUserEmail,
      phone: null,
      created_at: new Date().toISOString(),
    });
  }

  const balanceMap = new Map<string, Record<string, unknown>>();
  for (const row of accountBalancesRes.data) {
    const key = String(row.account_id || row.id || '');
    if (key) balanceMap.set(key, row);
  }

  const accounts = sortByDateAsc(
    accountsRes.data.map((raw) => mapAccountRow(raw, balanceMap.get(String(raw.id)))),
    (a) => a.created_at
  );
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  const transactions = sortByDateDesc(
    txRes.data.map((rawTx) => {
      const accountId = String(rawTx.account_id || rawTx.from_account_id || '');
      const toAccountId = (rawTx.to_account_id as string | null | undefined) || null;
      const createdBy = String(rawTx.created_by || rawTx.submitted_by || '');
      const txType = (rawTx.type || rawTx.transaction_type || 'deposit') as TransactionType;
      const acc = accountMap.get(accountId);
      const toAcc = toAccountId ? accountMap.get(toAccountId) : undefined;
      const creatorProfile = profileMap.get(createdBy);
      const parsed = parseCombinedDescription(rawTx.description, rawTx.category, rawTx.reference_no);
      return {
        ...(rawTx as unknown as Transaction),
        account_id: accountId,
        to_account_id: toAccountId,
        type: txType,
        category: parsed.category,
        reference_no: parsed.referenceNo,
        description: parsed.displayDesc || null,
        created_by: createdBy,
        account: acc ? { id: acc.id, name: acc.name, account_type: acc.account_type } : null,
        to_account: toAcc ? { id: toAcc.id, name: toAcc.name, account_type: toAcc.account_type } : null,
        creator: creatorProfile
          ? { id: creatorProfile.id, full_name: creatorProfile.full_name }
          : null,
      };
    }),
    (tx) => tx.transaction_date || tx.created_at
  );

  const members = sortByDateAsc(
    membersRes.data.map((m) => ({
      ...m,
      profile: profileMap.get(m.user_id) || null,
    })),
    (m) => m.joined_at
  );

  const joinRequests = sortByDateDesc(
    requestsRes.data.map((r) => ({
      ...r,
      profile: profileMap.get(r.user_id) || null,
    })),
    (r) => r.created_at
  );

  const coreErrors = [accountsRes.error, txRes.error, membersRes.error].filter(
    (e): e is { message: string; code?: string; table: string } => Boolean(e)
  );

  const optionalErrors = [
    accountBalancesRes.error,
    requestsRes.error,
    businessesRes.error,
    bizTxRes.error,
    savingsRes.error,
    savingsContribRes.error,
    loansRes.error,
    loanPayRes.error,
    notificationsRes.error,
  ].filter((e): e is { message: string; code?: string; table: string } => Boolean(e));

  const businessTransactions = sortByDateDesc(
    (bizTxRes.data as unknown as Record<string, unknown>[]).map((raw) => {
      const parsed = parseCombinedDescription(raw.description, raw.category);
      return {
        ...(raw as unknown as BusinessTransaction),
        type: (raw.type || raw.transaction_type || 'income') as 'income' | 'expense',
        category: parsed.category,
        description: parsed.displayDesc || null,
        created_by: String(raw.created_by || raw.submitted_by || ''),
      };
    }),
    (b) => b.transaction_date || b.created_at
  );

  const businesses = sortByDateDesc(
    (businessesRes.data as unknown as Record<string, unknown>[]).map((raw) => {
      const parsed = parseCombinedDescription(raw.description, raw.category);
      return {
        ...(raw as unknown as Business),
        category: parsed.category || null,
        description: parsed.displayDesc || null,
        capital_allocated: Number(raw.capital_allocated ?? 0),
      };
    }),
    (b) => b.created_at
  );

  const savingsTotalsByGoal = computeSavingsTotalsByGoal(savingsContribRes.data);

  const savingsGoals = sortByDateDesc(
    (savingsRes.data as unknown as Record<string, unknown>[]).map((raw) => {
      const id = String(raw.id);
      return {
        ...(raw as unknown as SavingsGoal),
        current_amount: savingsTotalsByGoal[id] ?? Number(raw.current_amount ?? 0),
        target_amount: Number(raw.target_amount ?? 0),
      };
    }),
    (s) => s.created_at
  );

  const loans = sortByDateDesc(
    (loansRes.data as unknown as Record<string, unknown>[]).map((raw) => {
      const borrowerProfile = raw.borrower_id ? profileMap.get(String(raw.borrower_id)) : undefined;
      const parsedLoan = parseLoanDescription(
        raw.description,
        raw.borrower_name,
        raw.direction,
        borrowerProfile?.full_name || undefined
      );
      return {
        ...(raw as unknown as Loan),
        borrower_name: parsedLoan.borrowerName,
        direction: parsedLoan.direction,
        principal_amount: Number(raw.principal_amount ?? raw.amount ?? 0),
        paid_amount: Number(raw.paid_amount ?? 0),
        notes: (raw.notes as string | null | undefined) ?? parsedLoan.notes,
      };
    }),
    (l) => l.created_at
  );

  const groupLoanIds = new Set(loans.map((l) => l.id));
  const filteredLoanPayments = loanPayRes.data.filter((p) => groupLoanIds.has(p.loan_id));

  const notifications = sortByDateDesc(
    notificationsRes.data.map((raw) => ({
      ...(raw as unknown as NotificationItem),
      type: ((raw.type as NotificationItem['type']) || 'system') as NotificationItem['type'],
      is_read: Boolean(raw.is_read),
    })),
    (n) => n.created_at
  );

  const auditLogs = sortByDateDesc(auditLogsRes.data, (a) => a.created_at);

  return {
    accounts,
    transactions,
    members,
    joinRequests,
    businesses,
    businessTransactions,
    savingsGoals,
    savingsContributions: sortByDateDesc(savingsContribRes.data, (c) => c.created_at),
    loans,
    loanPayments: sortByDateDesc(filteredLoanPayments, (p) => p.created_at),
    notifications,
    auditLogs,
    missingTables: getMissingOptionalTables(),
    coreErrors,
    optionalErrors,
  };
}

export async function createAccount(
  client: SupabaseClient,
  params: {
    groupId: string;
    name: string;
    accountType: AccountType;
    accountNumberMasked?: string;
    institutionName?: string;
    initialBalance?: number;
    userId: string;
  }
): Promise<Account> {
  if (!params.groupId) {
    throw new Error('No active group selected. Please select or create a group first.');
  }
  const cleanName = params.name.trim();
  if (!cleanName) {
    throw new Error('Account name is required.');
  }
  const openingBalance = Number(params.initialBalance ?? 0);
  if (!Number.isFinite(openingBalance) || openingBalance < 0) {
    throw new Error('Opening balance must be a valid non-negative number.');
  }

  const { data, error } = await client
    .from('accounts')
    .insert({
      group_id: params.groupId,
      name: cleanName,
      account_type: params.accountType,
      account_number: params.accountNumberMasked?.trim() || null,
      holder_name: params.institutionName?.trim() || null,
      opening_balance: openingBalance,
    })
    .select('id, group_id, name, account_type, account_number, holder_name, opening_balance, created_at')
    .single();

  if (error) throw error;
  return mapAccountRow(data as Record<string, unknown>);
}

export async function updateAccount(
  client: SupabaseClient,
  accountId: string,
  updates: {
    name: string;
    accountNumberMasked?: string | null;
    institutionName?: string | null;
  }
): Promise<Account> {
  const cleanName = updates.name.trim();
  if (!cleanName) {
    throw new Error('Account name is required.');
  }

  const { data, error } = await client
    .from('accounts')
    .update({
      name: cleanName,
      account_number: updates.accountNumberMasked?.trim() || null,
      holder_name: updates.institutionName?.trim() || null,
    })
    .eq('id', accountId)
    .select('id, group_id, name, account_type, account_number, holder_name, opening_balance, created_at')
    .single();
  if (error) throw error;
  return mapAccountRow(data as Record<string, unknown>);
}

export async function deleteAccount(client: SupabaseClient, accountId: string): Promise<void> {
  const { error } = await client.from('accounts').delete().eq('id', accountId);
  if (error) throw error;
}

export async function submitTransaction(
  client: SupabaseClient,
  params: {
    groupId: string;
    accountId: string;
    toAccountId?: string | null;
    businessId?: string | null;
    businessName?: string | null;
    type: TransactionType;
    category: string;
    amount: number;
    description?: string;
    referenceNo?: string;
    transactionDate: string;
    userId: string;
  }
): Promise<Transaction> {
  if (params.amount <= 0 || !Number.isFinite(params.amount)) {
    throw new Error('Transaction amount must be greater than zero.');
  }
  if (params.type === 'transfer' && (!params.toAccountId || params.toAccountId === params.accountId)) {
    throw new Error('Select a different destination account for a transfer.');
  }

  const combinedDescription =
    [
      params.category?.trim(),
      params.businessName?.trim() ? `[${params.businessName.trim()}]` : '',
      params.description?.trim(),
      params.referenceNo?.trim() ? `Ref: ${params.referenceNo.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' — ') || null;

  // Pending transactions NEVER alter account balances on insert.
  const { data, error } = await client
    .from('transactions')
    .insert({
      group_id: params.groupId,
      from_account_id: params.accountId,
      to_account_id: params.type === 'transfer' ? params.toAccountId : null,
      transaction_type: params.type,
      amount: params.amount,
      description: combinedDescription,
      status: 'pending',
      transaction_date: params.transactionDate,
      submitted_by: params.userId,
    })
    .select(
      'id, group_id, from_account_id, to_account_id, transaction_type, amount, description, status, transaction_date, submitted_by, approved_by, approved_at, created_at'
    )
    .single();

  if (error) throw error;
  const raw = data as Record<string, unknown>;
  return {
    ...(raw as unknown as Transaction),
    account_id: String(raw.from_account_id || ''),
    type: (raw.transaction_type || params.type) as TransactionType,
    category: params.category.trim(),
    reference_no: params.referenceNo?.trim() || null,
    created_by: String(raw.submitted_by || params.userId),
  };
}

export async function deletePendingTransaction(client: SupabaseClient, transactionId: string): Promise<void> {
  const { error } = await client
    .from('transactions')
    .delete()
    .eq('id', transactionId)
    .eq('status', 'pending');
  if (error) throw error;
}

function isDecisionFormatError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  return code === '23514' || code === '22P02' || code === 'P0001' || msg.includes('decision') || msg.includes('invalid');
}

/**
 * Financial approvals MUST execute via Supabase PostgreSQL RPC functions
 * so ledger updates and row locks remain atomic and RLS-protected.
 */
export async function approveTransactionRpc(client: SupabaseClient, transactionId: string): Promise<void> {
  const reviewAttempt = await client.rpc('review_transaction', {
    _transaction_id: transactionId,
    _decision: 'approved',
    _note: null,
  });

  if (!reviewAttempt.error) return;

  if (isDecisionFormatError(reviewAttempt.error)) {
    const shortAttempt = await client.rpc('review_transaction', {
      _transaction_id: transactionId,
      _decision: 'approve',
      _note: null,
    });
    if (!shortAttempt.error) return;
    throw shortAttempt.error;
  }

  if (isMissingRpcError(reviewAttempt.error)) {
    const fallback = await client.rpc('approve_transaction', {
      p_transaction_id: transactionId,
    });
    if (!fallback.error) return;
    throw fallback.error;
  }

  throw reviewAttempt.error;
}

export async function rejectTransactionRpc(
  client: SupabaseClient,
  transactionId: string,
  reason?: string
): Promise<void> {
  const note = reason?.trim() || 'Declined by administrator';
  const reviewAttempt = await client.rpc('review_transaction', {
    _transaction_id: transactionId,
    _decision: 'rejected',
    _note: note,
  });

  if (!reviewAttempt.error) return;

  if (isDecisionFormatError(reviewAttempt.error)) {
    const shortAttempt = await client.rpc('review_transaction', {
      _transaction_id: transactionId,
      _decision: 'reject',
      _note: note,
    });
    if (!shortAttempt.error) return;
    throw shortAttempt.error;
  }

  if (isMissingRpcError(reviewAttempt.error)) {
    const fallback = await client.rpc('reject_transaction', {
      p_transaction_id: transactionId,
      p_reason: note,
    });
    if (!fallback.error) return;
    throw fallback.error;
  }

  throw reviewAttempt.error;
}

export async function approveMemberRequest(client: SupabaseClient, requestId: string): Promise<void> {
  const { error } = await client.rpc('approve_member_request', {
    p_request_id: requestId,
  });

  if (error && error.message?.includes('Could not find the function')) {
    const retry = await client.rpc('approve_member_request', {
      request_id: requestId,
    });
    if (!retry.error) return;
    throw retry.error;
  }
  if (error) throw error;
}

export async function rejectMemberRequest(client: SupabaseClient, requestId: string): Promise<void> {
  const { error } = await client.rpc('reject_member_request', {
    p_request_id: requestId,
  });

  if (error && error.message?.includes('Could not find the function')) {
    const retry = await client.rpc('reject_member_request', {
      request_id: requestId,
    });
    if (!retry.error) return;
    throw retry.error;
  }
  if (error) throw error;
}

export async function updateMemberRole(
  client: SupabaseClient,
  memberId: string,
  role: MemberRole
): Promise<void> {
  const { error } = await client.from('group_members').update({ role }).eq('id', memberId);
  if (error) throw error;
}

export async function updateMemberStatus(
  client: SupabaseClient,
  memberId: string,
  status: 'active' | 'inactive'
): Promise<void> {
  const { error } = await client.from('group_members').update({ status }).eq('id', memberId);
  if (error) throw error;
}

export async function updateGroupDetails(
  client: SupabaseClient,
  groupId: string,
  updates: { name: string; description?: string | null }
): Promise<Group> {
  const { data, error } = await client
    .from('groups')
    .update({
      name: updates.name.trim(),
    })
    .eq('id', groupId)
    .select('id, name, currency, created_by, created_at')
    .single();
  if (error) throw error;
  return normalizeGroupRow(data as Record<string, unknown>);
}

export async function createBusiness(
  client: SupabaseClient,
  params: {
    groupId: string;
    name: string;
    category?: string;
    description?: string;
    capitalAllocated: number;
    userId: string;
  }
): Promise<Business> {
  const combinedDesc =
    [params.category?.trim(), params.description?.trim()].filter(Boolean).join(' — ') || null;

  const { data, error } = await client
    .from('businesses')
    .insert({
      group_id: params.groupId,
      name: params.name.trim(),
      description: combinedDesc,
      status: 'active',
      created_by: params.userId,
    })
    .select('id, group_id, name, description, status, created_by, created_at')
    .single();
  if (error) throw error;
  const raw = data as Record<string, unknown>;
  return {
    ...(raw as unknown as Business),
    category: params.category?.trim() || null,
    description: params.description?.trim() || null,
    capital_allocated: Number(params.capitalAllocated || 0),
  };
}

export async function updateBusiness(
  client: SupabaseClient,
  businessId: string,
  updates: {
    name: string;
    category?: string | null;
    description?: string | null;
    capitalAllocated: number;
    status: 'active' | 'paused' | 'closed';
  }
): Promise<Business> {
  const combinedDesc =
    [updates.category?.trim(), updates.description?.trim()].filter(Boolean).join(' — ') || null;

  const { data, error } = await client
    .from('businesses')
    .update({
      name: updates.name.trim(),
      description: combinedDesc,
      status: updates.status,
    })
    .eq('id', businessId)
    .select('id, group_id, name, description, status, created_by, created_at')
    .single();
  if (error) throw error;
  const raw = data as Record<string, unknown>;
  return {
    ...(raw as unknown as Business),
    category: updates.category?.trim() || null,
    description: updates.description?.trim() || null,
    capital_allocated: Number(updates.capitalAllocated || 0),
  };
}

export async function deleteBusiness(client: SupabaseClient, businessId: string): Promise<void> {
  const { error } = await client.from('businesses').delete().eq('id', businessId);
  if (error) throw error;
}

export async function submitBusinessTransaction(
  client: SupabaseClient,
  params: {
    groupId: string;
    businessId: string;
    accountId?: string | null;
    type: 'income' | 'expense';
    category: string;
    amount: number;
    description?: string;
    transactionDate: string;
    userId: string;
  }
): Promise<BusinessTransaction> {
  const combinedDesc =
    [params.category?.trim(), params.description?.trim()].filter(Boolean).join(' — ') || null;

  const { data, error } = await client
    .from('business_transactions')
    .insert({
      group_id: params.groupId,
      business_id: params.businessId,
      transaction_type: params.type,
      amount: params.amount,
      description: combinedDesc,
      status: 'pending',
      transaction_date: params.transactionDate,
      submitted_by: params.userId,
    })
    .select(
      'id, group_id, business_id, transaction_type, amount, description, status, transaction_date, submitted_by, approved_by, approved_at, created_at'
    )
    .single();
  if (error) throw error;
  const raw = data as Record<string, unknown>;
  return {
    ...(raw as unknown as BusinessTransaction),
    type: (raw.transaction_type || params.type) as 'income' | 'expense',
    category: params.category.trim(),
    created_by: String(raw.submitted_by || params.userId),
  };
}

export async function approveBusinessTransactionRpc(
  client: SupabaseClient,
  bizTxId: string
): Promise<void> {
  const reviewAttempt = await client.rpc('review_business_transaction', {
    _transaction_id: bizTxId,
    _decision: 'approved',
    _note: null,
  });
  if (!reviewAttempt.error) return;

  if (isDecisionFormatError(reviewAttempt.error)) {
    const shortAttempt = await client.rpc('review_business_transaction', {
      _transaction_id: bizTxId,
      _decision: 'approve',
      _note: null,
    });
    if (!shortAttempt.error) return;
    throw shortAttempt.error;
  }

  if (isMissingRpcError(reviewAttempt.error)) {
    const fallback = await client.rpc('approve_business_transaction', {
      p_business_transaction_id: bizTxId,
    });
    if (!fallback.error) return;
    throw fallback.error;
  }
  throw reviewAttempt.error;
}

export async function rejectBusinessTransaction(
  client: SupabaseClient,
  bizTxId: string
): Promise<void> {
  const reviewAttempt = await client.rpc('review_business_transaction', {
    _transaction_id: bizTxId,
    _decision: 'rejected',
    _note: 'Declined by administrator',
  });
  if (!reviewAttempt.error) return;

  if (isDecisionFormatError(reviewAttempt.error)) {
    const shortAttempt = await client.rpc('review_business_transaction', {
      _transaction_id: bizTxId,
      _decision: 'reject',
      _note: 'Declined by administrator',
    });
    if (!shortAttempt.error) return;
    throw shortAttempt.error;
  }

  if (isMissingRpcError(reviewAttempt.error)) {
    const { error } = await client
      .from('business_transactions')
      .update({ status: 'rejected' })
      .eq('id', bizTxId)
      .eq('status', 'pending');
    if (error) throw error;
    return;
  }
  throw reviewAttempt.error;
}

export async function createSavingsGoal(
  client: SupabaseClient,
  params: {
    groupId: string;
    title: string;
    targetAmount: number;
    targetDate?: string;
    linkedAccountId?: string;
    userId: string;
  }
): Promise<SavingsGoal> {
  const { data, error } = await client
    .from('savings_goals')
    .insert({
      group_id: params.groupId,
      title: params.title.trim(),
      description: null,
      target_amount: params.targetAmount,
      target_date: params.targetDate || null,
      status: 'active',
      created_by: params.userId,
    })
    .select('id, group_id, title, description, target_amount, target_date, status, created_by, created_at')
    .single();
  if (error) throw error;
  const raw = data as Record<string, unknown>;
  return {
    ...(raw as unknown as SavingsGoal),
    current_amount: Number(raw.current_amount ?? 0),
    target_amount: Number(raw.target_amount ?? params.targetAmount),
  };
}

export async function updateSavingsGoal(
  client: SupabaseClient,
  goalId: string,
  updates: {
    title: string;
    targetAmount: number;
    targetDate?: string | null;
    status: 'active' | 'completed' | 'paused';
  }
): Promise<SavingsGoal> {
  const { data, error } = await client
    .from('savings_goals')
    .update({
      title: updates.title.trim(),
      target_amount: updates.targetAmount,
      target_date: updates.targetDate || null,
      status: updates.status,
    })
    .eq('id', goalId)
    .select('id, group_id, title, description, target_amount, target_date, status, created_by, created_at')
    .single();
  if (error) throw error;
  const raw = data as Record<string, unknown>;
  return {
    ...(raw as unknown as SavingsGoal),
    current_amount: Number(raw.current_amount ?? 0),
    target_amount: Number(raw.target_amount ?? updates.targetAmount),
  };
}

export async function deleteSavingsGoal(client: SupabaseClient, goalId: string): Promise<void> {
  const { error } = await client.from('savings_goals').delete().eq('id', goalId);
  if (error) throw error;
}

export async function contributeToSavingsGoal(
  client: SupabaseClient,
  params: {
    goalId: string;
    groupId: string;
    accountId: string;
    amount: number;
    userId: string;
    note?: string;
    contributionDate?: string;
    clientRequestId?: string;
  }
): Promise<void> {
  const { error } = await client.rpc('contribute_savings_goal', {
    p_goal_id: params.goalId,
    p_account_id: params.accountId,
    p_amount: params.amount,
    p_note: params.note?.trim() || null,
    p_contribution_date: params.contributionDate || null,
    p_client_request_id: params.clientRequestId || null,
  });

  if (!error) return;

  if (isMissingRpcError(error)) {
    const { error: insertErr } = await client.from('savings_contributions').insert({
      goal_id: params.goalId,
      group_id: params.groupId,
      account_id: params.accountId,
      contributor_id: params.userId,
      created_by: params.userId,
      amount: params.amount,
      contribution_date: params.contributionDate || undefined,
      note: params.note?.trim() || null,
      client_request_id: params.clientRequestId || null,
    });
    if (insertErr) {
      if (insertErr.code === '23505') return;
      if (isMissingTableError(insertErr)) {
        missingOptionalTables.add('savings_contributions');
        throw new Error(
          'Missing database feature: contribute_savings_goal RPC and savings_contributions table are not provisioned yet. Please run the migration SQL.'
        );
      }
      throw insertErr;
    }
    return;
  }
  throw error;
}

export async function createLoan(
  client: SupabaseClient,
  params: {
    groupId: string;
    borrowerName: string;
    direction: LoanDirection;
    principalAmount: number;
    dueDate?: string;
    accountId?: string;
    notes?: string;
    userId: string;
  }
): Promise<Loan> {
  const desc = buildLoanDescription({
    borrowerName: params.borrowerName,
    direction: params.direction,
    notes: params.notes,
  });

  const { data, error } = await client
    .from('loans')
    .insert({
      group_id: params.groupId,
      borrower_id: params.direction === 'given' ? params.userId : null,
      lender_id: params.userId,
      amount: params.principalAmount,
      paid_amount: 0,
      due_date: params.dueDate || null,
      description: desc,
      status: 'active',
      created_by: params.userId,
    })
    .select('id, group_id, borrower_id, lender_id, amount, paid_amount, due_date, description, status, created_by, created_at')
    .single();
  if (error) throw error;
  const raw = data as Record<string, unknown>;
  return {
    ...(raw as unknown as Loan),
    borrower_name: params.borrowerName.trim(),
    direction: params.direction,
    principal_amount: Number(raw.amount ?? params.principalAmount),
    paid_amount: Number(raw.paid_amount ?? 0),
    notes: params.notes?.trim() || null,
  };
}

export async function updateLoan(
  client: SupabaseClient,
  loanId: string,
  updates: {
    borrowerName: string;
    direction?: LoanDirection;
    dueDate?: string | null;
    notes?: string | null;
    status: LoanStatus;
  }
): Promise<Loan> {
  const direction = updates.direction || 'given';
  const desc = buildLoanDescription({
    borrowerName: updates.borrowerName,
    direction,
    notes: updates.notes,
  });
  const { data, error } = await client
    .from('loans')
    .update({
      due_date: updates.dueDate || null,
      description: desc,
      status: updates.status,
    })
    .eq('id', loanId)
    .select('id, group_id, borrower_id, lender_id, amount, paid_amount, due_date, description, status, created_by, created_at')
    .single();
  if (error) throw error;
  const raw = data as Record<string, unknown>;
  const parsed = parseLoanDescription(raw.description, updates.borrowerName, direction);
  return {
    ...(raw as unknown as Loan),
    borrower_name: parsed.borrowerName,
    direction: parsed.direction,
    principal_amount: Number(raw.amount ?? 0),
    paid_amount: Number(raw.paid_amount ?? 0),
    notes: parsed.notes,
  };
}

export async function deleteLoan(client: SupabaseClient, loanId: string): Promise<void> {
  const { error } = await client.from('loans').delete().eq('id', loanId);
  if (error) throw error;
}

export async function recordLoanRepayment(
  client: SupabaseClient,
  params: {
    loanId: string;
    accountId: string;
    amount: number;
    userId: string;
    note?: string;
    paymentDate?: string;
    clientRequestId?: string;
  }
): Promise<void> {
  const { error } = await client.rpc('record_loan_payment', {
    p_loan_id: params.loanId,
    p_account_id: params.accountId,
    p_amount: params.amount,
    p_note: params.note?.trim() || null,
    p_payment_date: params.paymentDate || null,
    p_client_request_id: params.clientRequestId || null,
  });

  if (!error) return;

  if (isMissingRpcError(error)) {
    const retry = await client.rpc('record_loan_payment', {
      p_loan_id: params.loanId,
      p_account_id: params.accountId,
      p_amount: params.amount,
      p_note: params.note?.trim() || null,
    });
    if (!retry.error) return;

    if (isMissingRpcError(retry.error)) {
      // Fallback directly to public.loans(amount, paid_amount, status) only if RPC is unprovisioned
      const { data: loanRow, error: fetchErr } = await client
        .from('loans')
        .select('id, amount, paid_amount')
        .eq('id', params.loanId)
        .single();
      if (fetchErr) throw fetchErr;

      const principal = Number((loanRow as { amount?: number }).amount ?? 0);
      const currentPaid = Number((loanRow as { paid_amount?: number }).paid_amount ?? 0);
      const remaining = Math.max(0, principal - currentPaid);
      if (principal > 0 && params.amount > remaining) {
        throw new Error(`Payment amount exceeds remaining due (${remaining}).`);
      }
      const nextPaid = currentPaid + params.amount;
      const nextStatus: LoanStatus = principal > 0 && nextPaid >= principal ? 'settled' : 'partially_paid';

      const { error: updateErr } = await client
        .from('loans')
        .update({ paid_amount: nextPaid, status: nextStatus })
        .eq('id', params.loanId);
      if (updateErr) throw updateErr;
      return;
    }

    throw retry.error;
  }

  throw error;
}

export async function fetchUserNotifications(
  client: SupabaseClient,
  userId: string
): Promise<NotificationItem[]> {
  const res = await safeListQuery<Record<string, unknown>>('notifications', () =>
    client.from('notifications').select('*').eq('user_id', userId).limit(50)
  );
  return sortByDateDesc(
    res.data.map((raw) => ({
      ...(raw as unknown as NotificationItem),
      type: ((raw.type as NotificationItem['type']) || 'system') as NotificationItem['type'],
      is_read: Boolean(raw.is_read),
    })),
    (n) => n.created_at
  );
}

export async function markNotificationRead(client: SupabaseClient, id: string): Promise<void> {
  const { error } = await client.from('notifications').update({ is_read: true }).eq('id', id);
  if (error) throw error;
}

export async function markAllNotificationsRead(client: SupabaseClient, userId: string): Promise<void> {
  const { error } = await client
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false);
  if (error) throw error;
}

export async function deleteNotification(client: SupabaseClient, id: string): Promise<void> {
  const { error } = await client.from('notifications').delete().eq('id', id);
  if (error) throw error;
}

export function subscribeToGroupRealtime(
  client: SupabaseClient | null,
  groupId: string,
  userId: string,
  onChange: () => void
): () => void {
  const supabase = assertClient(client);
  const channel: RealtimeChannel = supabase
    .channel(`fundmate-group-${groupId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'transactions', filter: `group_id=eq.${groupId}` },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'accounts', filter: `group_id=eq.${groupId}` },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'group_members', filter: `group_id=eq.${groupId}` },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'business_transactions', filter: `group_id=eq.${groupId}` },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'savings_goals', filter: `group_id=eq.${groupId}` },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'loans', filter: `group_id=eq.${groupId}` },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'businesses', filter: `group_id=eq.${groupId}` },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      () => onChange()
    );

  if (!missingOptionalTables.has('group_join_requests')) {
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'group_join_requests', filter: `group_id=eq.${groupId}` },
      () => onChange()
    );
  }
  if (!missingOptionalTables.has('savings_contributions')) {
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'savings_contributions', filter: `group_id=eq.${groupId}` },
      () => onChange()
    );
  }
  if (!missingOptionalTables.has('loan_payments')) {
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'loan_payments', filter: `group_id=eq.${groupId}` },
      () => onChange()
    );
  }

  channel.subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

export class MissingAdminRpcError extends Error {
  readonly rpcName: string;
  constructor(rpcName: string, message?: string) {
    super(message || `Admin RPC ${rpcName} is not provisioned in Supabase.`);
    this.name = 'MissingAdminRpcError';
    this.rpcName = rpcName;
  }
}

export function isMissingAdminRpcError(err: unknown): boolean {
  if (err instanceof MissingAdminRpcError) return true;
  if (err && typeof err === 'object') {
    const rec = err as { code?: string; message?: string };
    return isMissingRpcError(rec);
  }
  return false;
}

async function callSuperAdminRpc<T>(
  client: SupabaseClient,
  rpcName: string,
  args?: Record<string, unknown>
): Promise<T> {
  const { data: sessionData, error: sessionErr } = await client.auth.getSession();
  if (sessionErr) throw sessionErr;
  if (!sessionData.session?.user?.id) {
    throw new Error('Authentication required for Platform Admin Console RPC.');
  }
  const { data, error } = await client.rpc(rpcName, args ?? {});
  if (error) {
    if (isMissingRpcError(error)) {
      throw new MissingAdminRpcError(rpcName, error.message);
    }
    throw error;
  }
  return data as T;
}

export async function fetchPlatformOverview(client: SupabaseClient): Promise<PlatformOverview> {
  const data = await callSuperAdminRpc<Partial<PlatformOverview> | null>(
    client,
    'admin_get_platform_overview'
  );
  return {
    total_users: Number(data?.total_users ?? 0),
    total_groups: Number(data?.total_groups ?? 0),
    total_businesses: Number(data?.total_businesses ?? 0),
    total_accounts: Number(data?.total_accounts ?? 0),
    total_transactions: Number(data?.total_transactions ?? 0),
    pending_transactions: Number(data?.pending_transactions ?? 0),
    pending_business_transactions: Number(data?.pending_business_transactions ?? 0),
    approved_volume: Number(data?.approved_volume ?? 0),
    total_savings_goals: Number(data?.total_savings_goals ?? 0),
    total_savings_amount: Number(data?.total_savings_amount ?? 0),
    total_loans: Number(data?.total_loans ?? 0),
    active_loans: Number(data?.active_loans ?? 0),
    total_loan_principal: Number(data?.total_loan_principal ?? 0),
    total_loan_paid: Number(data?.total_loan_paid ?? 0),
    total_admins: Number(data?.total_admins ?? 0),
  };
}

export async function fetchPlatformUsers(
  client: SupabaseClient,
  search = '',
  limit = 60
): Promise<PlatformUserRow[]> {
  const rows = await callSuperAdminRpc<PlatformUserRow[] | null>(client, 'admin_list_users', {
    p_search: search.trim() || null,
    p_limit: limit,
  });
  return Array.isArray(rows) ? rows : [];
}

export async function fetchPlatformGroups(
  client: SupabaseClient,
  search = '',
  limit = 60
): Promise<PlatformGroupRow[]> {
  const rows = await callSuperAdminRpc<PlatformGroupRow[] | null>(client, 'admin_list_groups', {
    p_search: search.trim() || null,
    p_limit: limit,
  });
  return Array.isArray(rows) ? rows : [];
}

export async function fetchPlatformAccounts(
  client: SupabaseClient,
  search = '',
  limit = 100
): Promise<PlatformAccountRow[]> {
  const rows = await callSuperAdminRpc<PlatformAccountRow[] | null>(client, 'admin_list_accounts', {
    p_search: search.trim() || null,
    p_limit: limit,
  });
  return Array.isArray(rows) ? rows : [];
}

export async function setPlatformAccountActive(
  client: SupabaseClient,
  accountId: string,
  isActive: boolean,
  reason?: string
): Promise<void> {
  await callSuperAdminRpc<unknown>(client, 'admin_set_account_active', {
    p_account_id: accountId,
    p_is_active: isActive,
    p_reason: reason?.trim() || null,
  });
}

export async function fetchPlatformFinancialActivity(
  client: SupabaseClient,
  status: 'all' | 'pending' | 'approved' | 'rejected' = 'all',
  limit = 60
): Promise<PlatformFinancialActivity> {
  const data = await callSuperAdminRpc<Partial<PlatformFinancialActivity> | null>(
    client,
    'admin_list_financial_activity',
    {
      p_status: status,
      p_limit: limit,
    }
  );
  return {
    transactions: Array.isArray(data?.transactions) ? data.transactions : [],
    business_transactions: Array.isArray(data?.business_transactions)
      ? data.business_transactions
      : [],
  };
}

export async function fetchPlatformAdmins(client: SupabaseClient): Promise<PlatformAdminRow[]> {
  const rows = await callSuperAdminRpc<PlatformAdminRow[] | null>(
    client,
    'admin_list_platform_admins'
  );
  return Array.isArray(rows) ? rows : [];
}

export async function managePlatformAdmin(
  client: SupabaseClient,
  targetEmail: string,
  action: 'grant' | 'activate' | 'deactivate',
  note?: string
): Promise<void> {
  await callSuperAdminRpc<unknown>(client, 'admin_manage_platform_admin', {
    p_target_email: targetEmail.trim().toLowerCase(),
    p_action: action,
    p_note: note?.trim() || null,
  });
}

export async function sendSystemNotification(
  client: SupabaseClient,
  params: {
    targetUserId: string;
    title: string;
    message: string;
    groupId?: string | null;
  }
): Promise<void> {
  await callSuperAdminRpc<unknown>(client, 'admin_send_system_notification', {
    p_target_user_id: params.targetUserId,
    p_title: params.title.trim(),
    p_message: params.message.trim(),
    p_group_id: params.groupId || null,
  });
}

export async function fetchPlatformActivityLogs(
  client: SupabaseClient,
  limit = 60
): Promise<PlatformActivityLogs> {
  const data = await callSuperAdminRpc<Partial<PlatformActivityLogs> | null>(
    client,
    'admin_list_activity_logs',
    {
      p_limit: limit,
    }
  );
  return {
    admin_activity_logs: Array.isArray(data?.admin_activity_logs) ? data.admin_activity_logs : [],
    group_audit_logs: Array.isArray(data?.group_audit_logs) ? data.group_audit_logs : [],
  };
}
