import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  Lock,
  RefreshCw,
  Search,
  Send,
  Shield,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type {
  Account,
  AppTab,
  AuditLogEntry,
  Business,
  BusinessTransaction,
  GroupJoinRequest,
  PlatformAccountRow,
  PlatformActivityLogs,
  PlatformAdminRow,
  PlatformAdminStatus,
  PlatformFinancialActivity,
  PlatformGroupRow,
  PlatformOverview,
  PlatformUserRow,
  Transaction,
} from '../../types/fundmate';
import { formatBDT, formatDhakaDate, formatDhakaDateTime } from '../../utils/formatters';
import {
  approveBusinessTransactionRpc,
  approveMemberRequest,
  approveTransactionRpc,
  fetchPlatformAccounts,
  fetchPlatformActivityLogs,
  fetchPlatformAdmins,
  fetchPlatformFinancialActivity,
  fetchPlatformGroups,
  fetchPlatformOverview,
  fetchPlatformUsers,
  isMissingAdminRpcError,
  managePlatformAdmin,
  rejectBusinessTransaction,
  rejectMemberRequest,
  rejectTransactionRpc,
  sendSystemNotification,
  setPlatformAccountActive,
} from '../../services/fundmateApi';
import { TransactionStatusText } from '../common/StatusText';
import { formatSupabaseError } from '../../utils/supabaseError';
import { canAccessAdminConsole, isVerifiedSuperAdmin } from '../../utils/groupRoles';

interface AdminViewProps {
  supabase: SupabaseClient;
  currentUserId?: string | null;
  canApprove: boolean;
  isAdmin: boolean;
  hasActiveGroup?: boolean;
  platformAdminStatus?: PlatformAdminStatus | null;
  accounts: Account[];
  transactions: Transaction[];
  businesses: Business[];
  businessTransactions: BusinessTransaction[];
  joinRequests: GroupJoinRequest[];
  auditLogs?: AuditLogEntry[];
  joinRequestsTableMissing?: boolean;
  memberCount: number;
  onNavigate: (tab: AppTab) => void;
  onRefresh: () => Promise<void> | void;
  onRefreshAdminStatus?: () => Promise<void> | void;
}

type AdminSubTab = 'overview' | 'users' | 'groups' | 'activity';

export function AdminView({
  supabase,
  currentUserId = null,
  canApprove,
  isAdmin,
  hasActiveGroup = true,
  platformAdminStatus = null,
  accounts,
  transactions,
  businesses,
  businessTransactions,
  joinRequests,
  auditLogs = [],
  joinRequestsTableMissing = false,
  memberCount,
  onNavigate,
  onRefresh,
  onRefreshAdminStatus,
}: AdminViewProps) {
  const { lang, t } = useLanguage();
  const isSuperAdmin = isVerifiedSuperAdmin(platformAdminStatus, currentUserId);
  const isPrimarySuperAdmin = isSuperAdmin && Boolean(platformAdminStatus?.is_primary);
  const canOpenConsole = canAccessAdminConsole(canApprove, platformAdminStatus, currentUserId);

  const [subTab, setSubTab] = useState<AdminSubTab>('overview');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reasonMap, setReasonMap] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Platform Super Admin state
  const [loadingPlatform, setLoadingPlatform] = useState(false);
  const [rpcMissing, setRpcMissing] = useState(false);
  const [platformOverview, setPlatformOverview] = useState<PlatformOverview | null>(null);
  const [platformUsers, setPlatformUsers] = useState<PlatformUserRow[]>([]);
  const [platformGroups, setPlatformGroups] = useState<PlatformGroupRow[]>([]);
  const [platformAccounts, setPlatformAccounts] = useState<PlatformAccountRow[]>([]);
  const [platformAdmins, setPlatformAdmins] = useState<PlatformAdminRow[]>([]);
  const [platformActivity, setPlatformActivity] = useState<PlatformFinancialActivity>({
    transactions: [],
    business_transactions: [],
  });
  const [platformLogs, setPlatformLogs] = useState<PlatformActivityLogs>({
    admin_activity_logs: [],
    group_audit_logs: [],
  });

  // Search & control inputs
  const [userSearch, setUserSearch] = useState('');
  const [groupSearch, setGroupSearch] = useState('');
  const [accountSearch, setAccountSearch] = useState('');
  const [debouncedUserSearch, setDebouncedUserSearch] = useState('');
  const [debouncedGroupSearch, setDebouncedGroupSearch] = useState('');
  const [debouncedAccountSearch, setDebouncedAccountSearch] = useState('');
  const [activityStatusFilter, setActivityStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');

  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminNote, setNewAdminNote] = useState('');
  const [confirmAdminEmail, setConfirmAdminEmail] = useState<string | null>(null);
  const [accountReasonMap, setAccountReasonMap] = useState<Record<string, string>>({});
  const [confirmAccountToggleId, setConfirmAccountToggleId] = useState<string | null>(null);

  // System Notification composer
  const [notifUserId, setNotifUserId] = useState('');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifMessage, setNotifMessage] = useState('');
  const [sendingNotif, setSendingNotif] = useState(false);
  const [refreshingStatus, setRefreshingStatus] = useState(false);

  const accountMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) map.set(acc.id, acc.name);
    return map;
  }, [accounts]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedUserSearch(userSearch), 300);
    return () => clearTimeout(timer);
  }, [userSearch]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedGroupSearch(groupSearch), 300);
    return () => clearTimeout(timer);
  }, [groupSearch]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedAccountSearch(accountSearch), 300);
    return () => clearTimeout(timer);
  }, [accountSearch]);

  const loadPlatformConsoleData = useCallback(async () => {
    if (!isSuperAdmin) return;
    setLoadingPlatform(true);
    try {
      const [overview, users, groupsList, accountsList, adminsList, activity, logs] = await Promise.all([
        fetchPlatformOverview(supabase),
        fetchPlatformUsers(supabase, debouncedUserSearch, 80),
        fetchPlatformGroups(supabase, debouncedGroupSearch, 80),
        fetchPlatformAccounts(supabase, debouncedAccountSearch, 100),
        fetchPlatformAdmins(supabase),
        fetchPlatformFinancialActivity(supabase, activityStatusFilter, 60),
        fetchPlatformActivityLogs(supabase, 60),
      ]);
      setRpcMissing(false);
      setPlatformOverview(overview);
      setPlatformUsers(users);
      setPlatformGroups(groupsList);
      setPlatformAccounts(accountsList);
      setPlatformAdmins(adminsList);
      setPlatformActivity(activity);
      setPlatformLogs(logs);
      if (users.length > 0) {
        setNotifUserId((prev) => prev || users[0].user_id);
      }
    } catch (err) {
      if (isMissingAdminRpcError(err)) {
        setRpcMissing(true);
      } else {
        setError(formatSupabaseError(err, lang, 'Unable to load Platform Admin Console data.'));
      }
    } finally {
      setLoadingPlatform(false);
    }
  }, [supabase, isSuperAdmin, debouncedUserSearch, debouncedGroupSearch, debouncedAccountSearch, activityStatusFilter, lang]);

  useEffect(() => {
    if (isSuperAdmin) {
      void loadPlatformConsoleData();
    }
  }, [isSuperAdmin, loadPlatformConsoleData]);

  const pendingTransactions = transactions.filter((tx) => tx.status === 'pending');
  const pendingBizTransactions = businessTransactions.filter((b) => b.status === 'pending');
  const reviewedTransactions = transactions.filter((tx) => tx.status !== 'pending').slice(0, 15);
  const pendingRequests = joinRequests.filter((r) => r.status === 'pending');

  const handleRefreshStatusClick = async () => {
    if (!onRefreshAdminStatus) return;
    setRefreshingStatus(true);
    try {
      await Promise.resolve(onRefreshAdminStatus());
      if (isSuperAdmin) {
        await loadPlatformConsoleData();
      }
    } finally {
      setRefreshingStatus(false);
    }
  };

  const handleApproveTx = async (txId: string) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(txId);
    try {
      await approveTransactionRpc(supabase, txId);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'লেনদেন অনুমোদিত হয়েছে।' : 'Transaction approved.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Transaction approval RPC failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectTx = async (txId: string) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(txId);
    try {
      await rejectTransactionRpc(supabase, txId, reasonMap[txId] || 'Declined by administrator');
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'লেনদেন বাতিল করা হয়েছে।' : 'Transaction rejected.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Transaction rejection RPC failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleBizDecision = async (bizTxId: string, approve: boolean) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(bizTxId);
    try {
      if (approve) await approveBusinessTransactionRpc(supabase, bizTxId);
      else await rejectBusinessTransaction(supabase, bizTxId);
      await Promise.resolve(onRefresh());
      setSuccess(
        approve
          ? lang === 'bn'
            ? 'ব্যবসায়িক লেনদেন অনুমোদিত হয়েছে।'
            : 'Business transaction approved.'
          : lang === 'bn'
          ? 'ব্যবসায়িক লেনদেন বাতিল করা হয়েছে।'
          : 'Business transaction rejected.'
      );
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Business transaction decision failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleMemberDecision = async (reqId: string, approve: boolean) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(reqId);
    try {
      if (approve) await approveMemberRequest(supabase, reqId);
      else await rejectMemberRequest(supabase, reqId);
      await Promise.resolve(onRefresh());
      setSuccess(
        approve
          ? lang === 'bn'
            ? 'সদস্য অনুরোধ অনুমোদিত হয়েছে।'
            : 'Member approved.'
          : lang === 'bn'
          ? 'সদস্য অনুরোধ প্রত্যাখ্যান করা হয়েছে।'
          : 'Member request declined.'
      );
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Member decision failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyId === 'grant-admin') return;
    setError(null);
    setSuccess(null);
    if (!newAdminEmail.trim()) {
      setError(lang === 'bn' ? 'যাচাইকৃত ব্যবহারকারীর ইমেইল লিখুন।' : 'Please enter a verified user email address.');
      return;
    }
    setBusyId('grant-admin');
    try {
      await managePlatformAdmin(supabase, newAdminEmail, 'grant', newAdminNote);
      setNewAdminEmail('');
      setNewAdminNote('');
      await loadPlatformConsoleData();
      setSuccess(lang === 'bn' ? 'সুপার অ্যাডমিন অনুমোদন যুক্ত হয়েছে।' : 'Super Admin granted successfully.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to grant Super Admin.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleSecondaryAdmin = async (admin: PlatformAdminRow) => {
    if (!admin.email || admin.is_primary || busyId === admin.user_id) return;
    setError(null);
    setSuccess(null);
    setBusyId(admin.user_id);
    try {
      await managePlatformAdmin(supabase, admin.email, admin.is_active ? 'deactivate' : 'activate');
      setConfirmAdminEmail(null);
      await loadPlatformConsoleData();
      setSuccess(
        admin.is_active
          ? lang === 'bn'
            ? 'সুপার অ্যাডমিন নিষ্ক্রিয় করা হয়েছে।'
            : 'Secondary Super Admin deactivated.'
          : lang === 'bn'
          ? 'সুপার অ্যাডমিন সক্রিয় করা হয়েছে।'
          : 'Secondary Super Admin activated.'
      );
    } catch (err) {
      setConfirmAdminEmail(null);
      setError(formatSupabaseError(err, lang, 'Unable to update platform admin status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleAccountActive = async (acc: PlatformAccountRow) => {
    if (busyId === acc.id) return;
    setError(null);
    setSuccess(null);
    setBusyId(acc.id);
    try {
      await setPlatformAccountActive(supabase, acc.id, !acc.is_active, accountReasonMap[acc.id]);
      setConfirmAccountToggleId(null);
      await loadPlatformConsoleData();
      setSuccess(
        acc.is_active
          ? lang === 'bn'
            ? 'অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে।'
            : 'Account deactivated.'
          : lang === 'bn'
          ? 'অ্যাকাউন্ট সক্রিয় করা হয়েছে।'
          : 'Account activated.'
      );
    } catch (err) {
      setConfirmAccountToggleId(null);
      setError(formatSupabaseError(err, lang, 'Unable to update account status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleSendSystemNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingNotif) return;
    setError(null);
    setSuccess(null);
    if (!notifUserId || !notifTitle.trim() || !notifMessage.trim()) {
      setError(
        lang === 'bn'
          ? 'প্রাপক, শিরোনাম এবং বার্তা সঠিকভাবে পূরণ করুন।'
          : 'Select a target user and enter both title and message.'
      );
      return;
    }
    setSendingNotif(true);
    try {
      await sendSystemNotification(supabase, {
        targetUserId: notifUserId,
        title: notifTitle,
        message: notifMessage,
      });
      setNotifTitle('');
      setNotifMessage('');
      await loadPlatformConsoleData();
      setSuccess(lang === 'bn' ? 'সিস্টেম নোটিফিকেশন পাঠানো হয়েছে।' : 'System notification sent.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to send notification.'));
    } finally {
      setSendingNotif(false);
    }
  };

  if (platformAdminStatus?.verification_state === 'loading' && !canApprove) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
        <Shield className="w-8 h-8 text-slate-400 mx-auto animate-pulse" />
        <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">{t.admin.title}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">{t.common.loading}</p>
      </div>
    );
  }

  if (!canOpenConsole) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
        <Shield className="w-8 h-8 text-slate-400 mx-auto" />
        <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">{t.admin.title}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">{t.admin.adminOnly}</p>
        {platformAdminStatus?.verification_state === 'error' && (
          <p className="text-xs text-red-600 dark:text-red-400 max-w-md mx-auto">
            {lang === 'bn'
              ? 'সার্ভার থেকে অ্যাডমিন যাচাই সম্পন্ন করা যায়নি (Fail-Closed)।'
              : 'Server-side admin verification unavailable (fail-closed).'}
          </p>
        )}
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium"
        >
          {t.common.backToDashboard}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{t.admin.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{t.admin.subtitle}</p>
        </div>

        {onRefreshAdminStatus && (
          <button
            type="button"
            disabled={refreshingStatus || loadingPlatform}
            onClick={() => void handleRefreshStatusClick()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingStatus || loadingPlatform ? 'animate-spin' : ''}`} />
            <span>{t.admin.refreshAdminStatus}</span>
          </button>
        )}
      </div>

      {isSuperAdmin && platformAdminStatus && (
        <section className="bg-[#0A192F] text-white rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-blue-300 shrink-0" />
              <h2 className="font-display text-base font-bold">{t.admin.platformGovernanceTitle}</h2>
            </div>
            <span className="text-xs font-semibold text-blue-200">
              {isPrimarySuperAdmin ? t.admin.primarySuperAdmin : t.admin.superAdmin}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">{t.admin.platformGovernanceDesc}</p>
          <div className="pt-1 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
            <span>
              {t.admin.verifiedAdminId}:{' '}
              <span className="font-mono text-white">{platformAdminStatus.user_id}</span>
            </span>

            {/* Sub-tab switcher for verified Super Admins */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(['overview', 'users', 'groups', 'activity'] as const).map((tabId) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setSubTab(tabId)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    subTab === tabId
                      ? 'bg-[#1D4ED8] text-white'
                      : 'bg-white/10 text-slate-200 hover:bg-white/20'
                  }`}
                >
                  {t.admin.tabs[tabId]}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2.5 text-sm text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {isSuperAdmin && rpcMissing && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          {t.admin.rpcNotProvisioned}
        </div>
      )}

      {/* PLATFORM SUPER ADMIN CONSOLE VIEWS */}
      {isSuperAdmin && !rpcMissing && subTab === 'overview' && platformOverview && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {t.admin.platformOverview}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.totalUsers}</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {platformOverview.total_users}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.totalGroups}</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {platformOverview.total_groups}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.totalBusinesses}</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {platformOverview.total_businesses}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.totalAccounts}</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {platformOverview.total_accounts}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.totalTransactions}</p>
              <p className="font-mono-nums text-2xl font-bold text-[#1D4ED8] dark:text-blue-400 mt-1">
                {platformOverview.total_transactions}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {formatBDT(platformOverview.approved_volume, lang, false)}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.totalSavings}</p>
              <p className="font-mono-nums text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                {formatBDT(platformOverview.total_savings_amount, lang, false)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {platformOverview.total_savings_goals} {t.admin.goalsLabel}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.totalLoans}</p>
              <p className="font-mono-nums text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1">
                {platformOverview.total_loans}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {platformOverview.active_loans} {t.admin.activeLabel}
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.superAdmin}</p>
              <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-white mt-1">
                {platformOverview.total_admins}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* SUB-TAB 2: USERS & PLATFORM ADMINS */}
      {isSuperAdmin && !rpcMissing && subTab === 'users' && (
        <div className="space-y-6">
          {/* Platform Super Admin Management */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex items-center gap-2.5">
              <Shield className="w-5 h-5 text-[#1D4ED8] dark:text-blue-400" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {t.admin.adminManagement} ({platformAdmins.length})
              </h2>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {platformAdmins.map((pa) => (
                <div key={pa.user_id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>{pa.full_name || pa.email || pa.user_id}</span>
                      {pa.is_primary && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] dark:text-blue-400">
                          <Lock className="w-3 h-3" />
                          {t.admin.primarySuperAdmin}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {pa.email} · {pa.is_active ? t.common.active : t.common.inactive}
                      {pa.note ? ` · ${pa.note}` : ''}
                    </p>
                  </div>

                  {pa.is_primary ? (
                    <span className="text-xs font-medium text-slate-400 inline-flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5" />
                      {t.admin.protectedLabel}
                    </span>
                  ) : (
                    isPrimarySuperAdmin && (
                      <div className="flex items-center gap-2">
                        {confirmAdminEmail === pa.email ? (
                          <>
                            <button
                              type="button"
                              disabled={busyId === pa.user_id}
                              onClick={() => void handleToggleSecondaryAdmin(pa)}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-medium"
                            >
                              {t.common.confirm}?
                            </button>
                            <button
                              type="button"
                              disabled={busyId === pa.user_id}
                              onClick={() => setConfirmAdminEmail(null)}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                            >
                              {t.common.cancel}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmAdminEmail(pa.email || null)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            {pa.is_active ? t.admin.deactivate : t.admin.activate}
                          </button>
                        )}
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>

            {isPrimarySuperAdmin && (
              <form
                onSubmit={handleGrantAdmin}
                className="pt-4 border-t border-slate-100 dark:border-slate-800 grid sm:grid-cols-3 gap-3 items-end"
              >
                <div>
                  <label htmlFor="grant-admin-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.admin.grantAdminEmail}
                  </label>
                  <input
                    id="grant-admin-email"
                    type="email"
                    required
                    value={newAdminEmail}
                    onChange={(e) => setNewAdminEmail(e.target.value)}
                    placeholder="co-admin@example.com"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="grant-admin-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t.admin.grantAdminNote}
                  </label>
                  <input
                    id="grant-admin-note"
                    type="text"
                    value={newAdminNote}
                    onChange={(e) => setNewAdminNote(e.target.value)}
                    placeholder="Operations Co-Admin"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyId === 'grant-admin'}
                  className="h-10 px-4 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{t.admin.grantAdminBtn}</span>
                </button>
              </form>
            )}
          </section>

          {/* Users Directory */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Users className="w-5 h-5 text-[#0A192F] dark:text-blue-400" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {t.admin.userManagement} ({platformUsers.length})
                </h2>
              </div>
              <div className="relative w-full sm:w-72">
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder={t.common.search}
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {platformUsers.map((u) => (
                <div key={u.user_id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {u.full_name || u.email || u.user_id}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {[
                        u.email,
                        u.phone,
                        `${u.group_count} ${t.admin.groupsLabel}`,
                        u.email_confirmed ? t.admin.confirmedLabel : t.admin.unconfirmedLabel,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                    {u.platform_role
                      ? u.is_primary
                        ? t.admin.primarySuperAdmin
                        : `${t.admin.superAdmin} (${u.platform_admin_active ? t.common.active : t.common.inactive})`
                      : formatDhakaDate(u.created_at, lang)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 3: GROUPS & ACCOUNT MONITORING */}
      {isSuperAdmin && !rpcMissing && subTab === 'groups' && (
        <div className="space-y-6">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Building2 className="w-5 h-5 text-[#0A192F] dark:text-blue-400" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {t.admin.groupManagement} ({platformGroups.length})
                </h2>
              </div>
              <div className="relative w-full sm:w-72">
                <input
                  type="text"
                  value={groupSearch}
                  onChange={(e) => setGroupSearch(e.target.value)}
                  placeholder={t.common.search}
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {platformGroups.map((g) => (
                <div key={g.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{g.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {g.creator_name || g.creator_email || g.created_by} · {formatDhakaDate(g.created_at, lang)}
                    </p>
                  </div>
                  <div className="font-mono-nums text-xs text-slate-600 dark:text-slate-300">
                    {g.member_count} {t.admin.membersLabel} · {g.account_count} {t.admin.accountsLabel} · {g.tx_count} tx ({g.pending_tx_count}{' '}
                    {t.admin.pendingLabel})
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-5 h-5 text-[#0A192F] dark:text-blue-400" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {t.admin.accountMonitoring} ({platformAccounts.length})
                </h2>
              </div>
              <div className="relative w-full sm:w-72">
                <input
                  type="text"
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder={t.common.search}
                  className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {platformAccounts.map((acc) => (
                <div key={acc.id} className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {acc.name}{' '}
                      <span className="font-mono-nums text-xs text-[#1D4ED8] dark:text-blue-400">
                        ({formatBDT(acc.current_balance, lang, false)})
                      </span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {[
                        acc.group_name,
                        t.accounts.types[acc.account_type] || acc.account_type,
                        acc.account_number,
                        acc.is_active ? t.common.active : t.common.inactive,
                        acc.control_reason,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={accountReasonMap[acc.id] || ''}
                      onChange={(e) => setAccountReasonMap((p) => ({ ...p, [acc.id]: e.target.value }))}
                      placeholder={t.admin.controlNotePlaceholder}
                      className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 w-44"
                    />
                    {confirmAccountToggleId === acc.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === acc.id}
                          onClick={() => void handleToggleAccountActive(acc)}
                          className="min-h-[36px] px-3 py-1 rounded-xl bg-amber-600 text-white text-xs font-medium"
                        >
                          {t.common.confirm}?
                        </button>
                        <button
                          type="button"
                          disabled={busyId === acc.id}
                          onClick={() => setConfirmAccountToggleId(null)}
                          className="min-h-[36px] px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                        >
                          {t.common.cancel}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAccountToggleId(acc.id)}
                        className="min-h-[36px] px-3 py-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        {acc.is_active ? t.admin.deactivate : t.admin.activate}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* SUB-TAB 4: FINANCIAL MONITORING, SYSTEM NOTIFICATIONS & AUDIT HISTORY */}
      {isSuperAdmin && !rpcMissing && subTab === 'activity' && (
        <div className="space-y-6">
          {/* Send System Notification */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Bell className="w-5 h-5 text-[#1D4ED8] dark:text-blue-400" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {t.admin.sendNotification}
              </h2>
            </div>

            <form onSubmit={handleSendSystemNotification} className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <select
                  aria-label="Target User"
                  value={notifUserId}
                  onChange={(e) => setNotifUserId(e.target.value)}
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  {platformUsers.map((u) => (
                    <option key={u.user_id} value={u.user_id}>
                      {u.full_name || u.email} ({u.email})
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={notifTitle}
                  onChange={(e) => setNotifTitle(e.target.value)}
                  placeholder={t.admin.notificationTitle}
                  className="h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  required
                  value={notifMessage}
                  onChange={(e) => setNotifMessage(e.target.value)}
                  placeholder={t.admin.notificationBody}
                  className="flex-1 h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={sendingNotif || !notifUserId}
                  className="h-10 px-4 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t.admin.sendBtn}</span>
                </button>
              </div>
            </form>
          </section>

          {/* Cross-group Financial Activity */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {t.admin.financialMonitoring}
              </h2>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setActivityStatusFilter(st)}
                    className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg ${
                      activityStatusFilter === st
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {st === 'all' ? t.transactions.filterAll : t.transactions.status[st]}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {platformActivity.transactions.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">{t.transactions.noTransactions}</p>
              ) : (
                platformActivity.transactions.slice(0, 30).map((tx) => (
                  <div key={tx.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {tx.description || tx.type} ·{' '}
                        <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                          {tx.group_name || tx.group_id}
                        </span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {[tx.account_name, tx.submitter_name, formatDhakaDate(tx.transaction_date, lang)]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <TransactionStatusText status={tx.status} />
                      <span className="font-mono-nums text-sm font-bold text-slate-900 dark:text-white">
                        {formatBDT(tx.amount, lang)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Admin Activity History & Group Audit Logs */}
          <div className="grid lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {t.admin.adminActivityHistory}
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {platformLogs.admin_activity_logs.slice(0, 20).map((item) => (
                  <div key={item.id} className="py-2.5 text-xs">
                    <p className="font-semibold text-slate-900 dark:text-white">{item.action}</p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {item.actor_email || item.actor_user_id} · {formatDhakaDateTime(item.created_at, lang)}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {t.admin.groupAuditHistory}
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {platformLogs.group_audit_logs.slice(0, 20).map((item) => (
                  <div key={item.id} className="py-2.5 text-xs">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {item.action} {item.group_name ? `· ${item.group_name}` : ''}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      {formatDhakaDateTime(item.created_at, lang)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* GROUP-SCOPED APPROVAL QUEUES (shown in Overview sub-tab or for Group Admins/Treasurers) */}
      {(!isSuperAdmin || subTab === 'overview') && (
        <>
          {(!hasActiveGroup || !canApprove) && isSuperAdmin ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-sm text-slate-600 dark:text-slate-300">
              {!hasActiveGroup ? t.admin.noActiveGroupNotice : t.admin.adminOnly}
            </div>
          ) : (
            <>
              {/* Admin Governance KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.pendingTxQueue}</p>
                  <p className="font-mono-nums text-2xl font-bold text-amber-700 dark:text-amber-400 mt-1">
                    {pendingTransactions.length}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.businesses.recordBizTx}</p>
                  <p className="font-mono-nums text-2xl font-bold text-[#1D4ED8] dark:text-blue-400 mt-1">
                    {pendingBizTransactions.length}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.admin.pendingMembersQueue}</p>
                  <p className="font-mono-nums text-2xl font-bold text-[#0A192F] dark:text-white mt-1">
                    {pendingRequests.length}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.nav.members}</p>
                  <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-white mt-1">
                    {memberCount}
                  </p>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center gap-3 text-xs text-slate-700 dark:text-slate-300">
                <Shield className="w-4 h-4 text-[#0A192F] dark:text-blue-400 shrink-0" />
                <span>{t.admin.rpcNotice}</span>
              </div>

              {/* Pending Transactions Approval Queue */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-4">
                  {t.admin.pendingTxQueue} ({pendingTransactions.length})
                </h2>

                {pendingTransactions.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">{t.transactions.noTransactions}</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pendingTransactions.map((tx) => {
                      const fromAcc = tx.account?.name || accountMap.get(tx.account_id) || 'Account';
                      const toAcc =
                        tx.to_account?.name || (tx.to_account_id ? accountMap.get(tx.to_account_id) : '');
                      return (
                        <div key={tx.id} className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                              {tx.description || tx.category} ·{' '}
                              <span className="font-mono-nums text-[#0A192F] dark:text-blue-400">
                                {formatBDT(tx.amount, lang)}
                              </span>
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400">
                              {t.transactions.types[tx.type]} · {toAcc ? `${fromAcc} -> ${toAcc}` : fromAcc} ·{' '}
                              {formatDhakaDate(tx.transaction_date, lang)}
                              {tx.creator?.full_name ? ` · By ${tx.creator.full_name}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={reasonMap[tx.id] || ''}
                              onChange={(e) => setReasonMap((prev) => ({ ...prev, [tx.id]: e.target.value }))}
                              placeholder={t.transactions.rejectReason}
                              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 w-44"
                            />
                            <button
                              type="button"
                              disabled={busyId === tx.id}
                              onClick={() => handleApproveTx(tx.id)}
                              className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{t.transactions.approve}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === tx.id}
                              onClick={() => handleRejectTx(tx.id)}
                              className="min-h-[40px] px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>{t.transactions.reject}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Pending Business Entries Queue */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-4">
                  {t.businesses.recordBizTx} ({pendingBizTransactions.length})
                </h2>

                {pendingBizTransactions.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">{t.transactions.noTransactions}</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pendingBizTransactions.map((entry) => {
                      const bizName = businesses.find((b) => b.id === entry.business_id)?.name || t.nav.businesses;
                      return (
                        <div key={entry.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                              {entry.description || entry.category} ·{' '}
                              <span className="font-mono-nums text-[#0A192F] dark:text-blue-400">
                                {formatBDT(entry.amount, lang)}
                              </span>
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                              {bizName} · {entry.type} · {formatDhakaDate(entry.transaction_date, lang)}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={() => handleBizDecision(entry.id, true)}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{t.transactions.approve}</span>
                            </button>
                            <button
                              type="button"
                              disabled={busyId === entry.id}
                              onClick={() => handleBizDecision(entry.id, false)}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>{t.transactions.reject}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Pending Member Approvals */}
              {isAdmin && (
                <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-4">
                    {t.admin.pendingMembersQueue} ({pendingRequests.length})
                  </h2>

                  {pendingRequests.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      {joinRequestsTableMissing
                        ? lang === 'bn'
                          ? 'এই ডাটাবেজে group_join_requests টেবিল নেই (join_group RPC ব্যবহৃত হচ্ছে)।'
                          : 'Join request queue table (group_join_requests) is not provisioned in this database.'
                        : t.members.noRequests}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {pendingRequests.map((req) => (
                        <div key={req.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                              {req.profile?.full_name || req.profile?.email || req.user_id}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {req.profile?.email || ''} · {formatDhakaDate(req.created_at, lang)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyId === req.id}
                              onClick={() => handleMemberDecision(req.id, true)}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium"
                            >
                              {t.members.approveMember}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === req.id}
                              onClick={() => handleMemberDecision(req.id, false)}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium"
                            >
                              {t.members.rejectMember}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Recent Audit Log */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">{t.admin.recentAudit}</h2>
                {reviewedTransactions.length === 0 && auditLogs.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">{t.transactions.noTransactions}</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {reviewedTransactions.map((tx) => (
                      <div key={tx.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                        <div>
                          <p className="font-medium text-slate-900 dark:text-white">{tx.description || tx.category}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatDhakaDateTime(tx.approved_at || tx.created_at, lang)}
                          </p>
                        </div>
                        <div className="flex items-center gap-4">
                          <TransactionStatusText status={tx.status} />
                          <span className="font-mono-nums font-semibold text-slate-900 dark:text-white">
                            {formatBDT(tx.amount, lang)}
                          </span>
                        </div>
                      </div>
                    ))}
                    {auditLogs.slice(0, 10).map((log) => (
                      <div key={log.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                        <div>
                          <p className="font-medium text-slate-900 dark:text-white">{log.action}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatDhakaDateTime(log.created_at, lang)}
                          </p>
                        </div>
                        {log.details != null && (
                          <span className="text-xs text-slate-500 dark:text-slate-400 max-w-md truncate">
                            {typeof log.details === 'string' ? log.details : JSON.stringify(log.details)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
