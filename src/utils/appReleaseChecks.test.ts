import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { translations } from '../i18n/translations';
import {
  APP_TABS,
  buildHashForTab,
  isValidAppTab,
  resolveTabFromLocation,
} from './navigation';
import { resolveInitialTheme } from '../i18n/ThemeContext';
import {
  fetchPlatformAccounts,
  fetchPlatformActivityLogs,
  fetchPlatformAdmins,
  fetchPlatformAdminStatus,
  fetchPlatformFinancialActivity,
  fetchPlatformGroups,
  fetchPlatformOverview,
  fetchPlatformUsers,
  isMissingAdminRpcError,
  managePlatformAdmin,
  MissingAdminRpcError,
  sendSystemNotification,
  setPlatformAccountActive,
} from '../services/fundmateApi';

function createMockSupabase(options: {
  sessionUser?: { id: string; email?: string; is_anonymous?: boolean } | null;
  rpcHandler: (
    fn: string,
    args?: Record<string, unknown>
  ) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>;
}): SupabaseClient {
  return {
    auth: {
      getSession: async () => ({
        data: { session: options.sessionUser ? { user: options.sessionUser } : null },
        error: null,
      }),
    },
    rpc: (fn: string, args?: Record<string, unknown>) => options.rpcHandler(fn, args),
  } as unknown as SupabaseClient;
}

test('navigation helpers cover all 11 AppTab routes cleanly', () => {
  assert.equal(APP_TABS.length, 11);
  for (const tab of APP_TABS) {
    assert.equal(isValidAppTab(tab), true);
    assert.equal(buildHashForTab(tab), `#/${tab}`);
  }
  assert.equal(isValidAppTab('unknown-tab'), false);
  assert.equal(resolveTabFromLocation(), 'dashboard');
});

test('resolveInitialTheme defaults safely to light in non-browser environment', () => {
  assert.equal(resolveInitialTheme(), 'light');
});

test('fetchPlatformAdminStatus fails closed on 42501, anonymous user, and user mismatch', async () => {
  const deniedClient = createMockSupabase({
    sessionUser: { id: 'user-1', email: 'regular@example.com' },
    rpcHandler: async () => ({
      data: null,
      error: { code: '42501', message: 'permission denied' },
    }),
  });
  const denied = await fetchPlatformAdminStatus(deniedClient, 'user-1');
  assert.equal(denied.is_super_admin, false);
  assert.equal(denied.verification_state, 'error');
  assert.equal(denied.verified_by, 'unverified');

  const anonClient = createMockSupabase({
    sessionUser: { id: 'anon-1', is_anonymous: true },
    rpcHandler: async () => ({ data: { user_id: 'anon-1', is_super_admin: true }, error: null }),
  });
  const anon = await fetchPlatformAdminStatus(anonClient, 'anon-1');
  assert.equal(anon.is_super_admin, false);
  assert.equal(anon.verification_state, 'error');

  const mismatchClient = createMockSupabase({
    sessionUser: { id: 'real-user' },
    rpcHandler: async () => ({ data: null, error: null }),
  });
  const mismatch = await fetchPlatformAdminStatus(mismatchClient, 'spoofed-user');
  assert.equal(mismatch.is_super_admin, false);
  assert.equal(mismatch.verification_state, 'error');

  const verifiedClient = createMockSupabase({
    sessionUser: { id: 'admin-1', email: 'admin@example.com' },
    rpcHandler: async (fn) => {
      assert.equal(fn, 'get_my_platform_admin_status');
      return {
        data: {
          user_id: 'admin-1',
          is_super_admin: true,
          is_primary: true,
          role: 'super_admin',
          is_active: true,
          granted_at: '2026-12-11T00:00:00Z',
        },
        error: null,
      };
    },
  });
  const verified = await fetchPlatformAdminStatus(verifiedClient, 'admin-1');
  assert.equal(verified.is_super_admin, true);
  assert.equal(verified.is_primary, true);
  assert.equal(verified.verified_by, 'rpc');
  assert.equal(verified.verification_state, 'verified');
});

test('All 10 Super Admin RPC wrappers forward exact payloads and classify PGRST202 as MissingAdminRpcError', async () => {
  const calls: Array<{ fn: string; args?: Record<string, unknown> }> = [];

  const mockClient = createMockSupabase({
    sessionUser: { id: 'admin-1' },
    rpcHandler: async (fn, args) => {
      calls.push({ fn, args });
      if (fn === 'admin_get_platform_overview') {
        return {
          data: {
            total_users: 12,
            total_groups: 3,
            approved_volume: 45000.5,
            total_admins: 2,
          },
          error: null,
        };
      }
      if (fn === 'admin_list_users' || fn === 'admin_list_groups' || fn === 'admin_list_accounts' || fn === 'admin_list_platform_admins') {
        return { data: [], error: null };
      }
      if (fn === 'admin_list_financial_activity') {
        return { data: { transactions: [], business_transactions: [] }, error: null };
      }
      if (fn === 'admin_list_activity_logs') {
        return { data: { admin_activity_logs: [], group_audit_logs: [] }, error: null };
      }
      return { data: { ok: true }, error: null };
    },
  });

  const overview = await fetchPlatformOverview(mockClient);
  assert.equal(overview.total_users, 12);
  assert.equal(overview.total_groups, 3);
  assert.equal(overview.approved_volume, 45000.5);
  assert.equal(overview.total_admins, 2);

  await fetchPlatformUsers(mockClient, '  tanjil ', 50);
  await fetchPlatformGroups(mockClient, ' Dhaka ', 40);
  await fetchPlatformAccounts(mockClient, ' bKash ', 30);
  await setPlatformAccountActive(mockClient, 'acc-1', false, 'Audit freeze');
  await fetchPlatformFinancialActivity(mockClient, 'pending', 25);
  await fetchPlatformAdmins(mockClient);
  await managePlatformAdmin(mockClient, '  CoAdmin@Example.com ', 'grant', 'Operations lead');
  await sendSystemNotification(mockClient, {
    targetUserId: 'user-2',
    title: '  System Notice ',
    message: '  Scheduled review ',
    groupId: 'grp-1',
  });
  await fetchPlatformActivityLogs(mockClient, 20);

  assert.deepEqual(
    calls.map((c) => c.fn),
    [
      'admin_get_platform_overview',
      'admin_list_users',
      'admin_list_groups',
      'admin_list_accounts',
      'admin_set_account_active',
      'admin_list_financial_activity',
      'admin_list_platform_admins',
      'admin_manage_platform_admin',
      'admin_send_system_notification',
      'admin_list_activity_logs',
    ]
  );

  assert.deepEqual(calls[1].args, { p_search: 'tanjil', p_limit: 50 });
  assert.deepEqual(calls[2].args, { p_search: 'Dhaka', p_limit: 40 });
  assert.deepEqual(calls[3].args, { p_search: 'bKash', p_limit: 30 });
  assert.deepEqual(calls[4].args, { p_account_id: 'acc-1', p_is_active: false, p_reason: 'Audit freeze' });
  assert.deepEqual(calls[5].args, { p_status: 'pending', p_limit: 25 });
  assert.deepEqual(calls[6].args, {});
  assert.deepEqual(calls[7].args, {
    p_target_email: 'coadmin@example.com',
    p_action: 'grant',
    p_note: 'Operations lead',
  });
  assert.deepEqual(calls[8].args, {
    p_target_user_id: 'user-2',
    p_title: 'System Notice',
    p_message: 'Scheduled review',
    p_group_id: 'grp-1',
  });
  assert.deepEqual(calls[9].args, { p_limit: 20 });

  const missingRpcClient = createMockSupabase({
    sessionUser: { id: 'admin-1' },
    rpcHandler: async () => ({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.admin_get_platform_overview' },
    }),
  });

  await assert.rejects(
    () => fetchPlatformOverview(missingRpcClient),
    (err: unknown) =>
      err instanceof MissingAdminRpcError &&
      err.rpcName === 'admin_get_platform_overview' &&
      isMissingAdminRpcError(err)
  );
});

function collectLeafKeyPaths(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectLeafKeyPaths(v as Record<string, unknown>, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort();
}

test('translations en and bn have identical key structure and non-empty strings', () => {
  const enKeys = collectLeafKeyPaths(translations.en as unknown as Record<string, unknown>);
  const bnKeys = collectLeafKeyPaths(translations.bn as unknown as Record<string, unknown>);
  assert.deepEqual(enKeys, bnKeys);
  assert.ok(enKeys.length > 100, 'Expected full translation key coverage');
});

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
}

test('all 7 SQL migrations preserve transaction safety, provenance, pinned UID, and schema compatibility', () => {
  const root = process.cwd();
  const migrationFiles = [
    '20261210_fundmate_final_features.sql',
    '20261210_primary_super_admin.sql',
    '20261210_primary_super_admin_verify.sql',
    '20261210_primary_super_admin_rollback.sql',
    '20261211_admin_console_rpcs.sql',
    '20261211_admin_console_rpcs_verify.sql',
    '20261211_admin_console_rpcs_rollback.sql',
  ];

  for (const fileName of migrationFiles) {
    const raw = fs.readFileSync(path.join(root, 'supabase/migrations', fileName), 'utf8');
    const codeOnly = stripSqlComments(raw);
    const matches = codeOnly.match(/\$[a-zA-Z0-9_]*\$/g) ?? [];
    const counts = new Map<string, number>();
    for (const tag of matches) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    for (const [tag, count] of counts.entries()) {
      assert.equal(count % 2, 0, `${fileName} has unbalanced dollar-quote tag ${tag}`);
    }
    assert.equal(
      /\bCREATE\s+OR\s+REPLACE\b/i.test(codeOnly),
      false,
      `${fileName} must not use CREATE OR REPLACE`
    );
    assert.equal(
      /\bCASCADE\b/i.test(codeOnly.replace(/'[^']*'/g, "''")),
      false,
      `${fileName} must not use CASCADE DDL`
    );
    assert.ok(/\bBEGIN\s*;/i.test(codeOnly), `${fileName} must start with BEGIN;`);
    if (fileName.endsWith('_verify.sql')) {
      assert.ok(/\bROLLBACK\s*;/i.test(codeOnly), `${fileName} verify script must end with ROLLBACK;`);
    } else {
      assert.ok(/\bCOMMIT\s*;/i.test(codeOnly), `${fileName} must end with COMMIT;`);
    }
  }

  const primarySql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261210_primary_super_admin.sql'),
    'utf8'
  );
  const primaryRollbackSql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261210_primary_super_admin_rollback.sql'),
    'utf8'
  );
  const adminRpcSql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261211_admin_console_rpcs.sql'),
    'utf8'
  );
  const adminVerifySql = fs.readFileSync(
    path.join(root, 'supabase/migrations/20261211_admin_console_rpcs_verify.sql'),
    'utf8'
  );

  const pinnedUid = '22d8b2d9-56b9-4feb-91c1-1e4cc07e2ca4';
  const primaryEmail = 'mahmudulhasantanjil12@gmail.com';

  for (const sql of [primarySql, primaryRollbackSql, adminRpcSql, adminVerifySql]) {
    assert.ok(sql.includes(pinnedUid), 'Expected pinned Primary Super Admin UID');
    assert.ok(sql.includes(primaryEmail), 'Expected Primary Super Admin email');
  }

  assert.equal(primarySql.includes('failed:%s'), false);
  assert.ok(primarySql.includes('SET search_path = pg_catalog'));

  assert.equal(adminRpcSql.includes('pa.granted_at'), false);
  assert.ok(adminRpcSql.includes('pa.created_at'));
  assert.ok(adminRpcSql.includes('SET search_path = pg_catalog'));
  assert.ok(
    adminRpcSql.includes('REVOKE ALL ON TABLE public.platform_account_controls FROM PUBLIC, anon, authenticated;')
  );
  assert.ok(
    adminRpcSql.includes('REVOKE ALL ON TABLE public.platform_admin_audit_logs FROM PUBLIC, anon, authenticated;')
  );
});

function extractTopLevelSql(sqlWithoutComments: string): string {
  let out = '';
  let i = 0;
  while (i < sqlWithoutComments.length) {
    const ch = sqlWithoutComments[i];
    if (ch === '$') {
      const m = sqlWithoutComments.slice(i).match(/^\$[a-zA-Z0-9_]*\$/);
      if (m) {
        const tag = m[0];
        const endIdx = sqlWithoutComments.indexOf(tag, i + tag.length);
        assert.notEqual(endIdx, -1, `Unclosed dollar-quote tag ${tag}`);
        out += ' __DOLLAR_BLOCK__ ';
        i = endIdx + tag.length;
        continue;
      }
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < sqlWithoutComments.length) {
        if (sqlWithoutComments[j] === "'" && sqlWithoutComments[j + 1] === "'") {
          j += 2;
        } else if (sqlWithoutComments[j] === "'") {
          j += 1;
          break;
        } else {
          j += 1;
        }
      }
      out += "''";
      i = j;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

test('FUNDMATE_ONE_SHOT_RELEASE.sql executes all 5 stages atomically with savepoint-scoped verification and zero destructive DDL', () => {
  const root = process.cwd();
  const oneShotPath = path.join(root, 'supabase/migrations/FUNDMATE_ONE_SHOT_RELEASE.sql');
  const raw = fs.readFileSync(oneShotPath, 'utf8');
  const codeOnly = stripSqlComments(raw);
  const topLevel = extractTopLevelSql(codeOnly);

  const beginMatches = topLevel.match(/\bBEGIN\s*;/gi) ?? [];
  const commitMatches = topLevel.match(/\bCOMMIT\s*;/gi) ?? [];
  const bareRollbackMatches = topLevel.match(/\bROLLBACK\s*;/gi) ?? [];
  assert.equal(beginMatches.length, 1, 'Expected exactly 1 outer BEGIN;');
  assert.equal(commitMatches.length, 1, 'Expected exactly 1 outer COMMIT;');
  assert.equal(bareRollbackMatches.length, 0, 'Must have 0 standalone ROLLBACK; statements inside outer transaction');

  const dollarMatches = codeOnly.match(/\$[a-zA-Z0-9_]*\$/g) ?? [];
  const counts = new Map<string, number>();
  for (const tag of dollarMatches) {
    counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  for (const [tag, count] of counts.entries()) {
    assert.equal(count % 2, 0, `FUNDMATE_ONE_SHOT_RELEASE.sql has unbalanced dollar tag ${tag}`);
  }

  assert.equal(/\bCREATE\s+OR\s+REPLACE\b/i.test(codeOnly), false);
  assert.equal(/\bCASCADE\b/i.test(codeOnly.replace(/'[^']*'/g, "''")), false);
  assert.equal(/\bTRUNCATE\b/i.test(topLevel), false);
  assert.equal(
    /\bDROP\s+(TABLE|FUNCTION|POLICY|INDEX|CONSTRAINT|TRIGGER|SCHEMA)\b/i.test(topLevel),
    false
  );
  assert.equal(/\bDISABLE\s+ROW\s+LEVEL\s+SECURITY\b/i.test(codeOnly), false);

  const expectedFlow = [
    'BEGIN;',
    'public._fm_is_active_member',
    'public.get_my_platform_admin_status',
    'SAVEPOINT sp_verify_primary_admin;',
    'RESET ROLE;',
    'ROLLBACK TO SAVEPOINT sp_verify_primary_admin;',
    'RELEASE SAVEPOINT sp_verify_primary_admin;',
    'public.admin_get_platform_overview',
    'SAVEPOINT sp_verify_admin_console;',
    'ROLLBACK TO SAVEPOINT sp_verify_admin_console;',
    'RELEASE SAVEPOINT sp_verify_admin_console;',
    'COMMIT;',
  ];

  let prevIdx = -1;
  for (const marker of expectedFlow) {
    const idx = raw.indexOf(marker, prevIdx + 1);
    assert.ok(idx > prevIdx, `Missing or out-of-order marker in FUNDMATE_ONE_SHOT_RELEASE.sql: ${marker}`);
    prevIdx = idx;
  }

  assert.ok(raw.includes('22d8b2d9-56b9-4feb-91c1-1e4cc07e2ca4'));
  assert.ok(raw.includes('mahmudulhasantanjil12@gmail.com'));
});

