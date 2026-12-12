import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AlertCircle } from 'lucide-react';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import { ThemeProvider } from './i18n/ThemeContext';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { getSupabaseClient, isSupabaseConfigured } from './lib/supabase';
import type {
  Account,
  AppTab,
  AuditLogEntry,
  Business,
  BusinessTransaction,
  Group,
  GroupJoinRequest,
  GroupMember,
  Loan,
  LoanPayment,
  NotificationItem,
  PlatformAdminStatus,
  Profile,
  SavingsContribution,
  SavingsGoal,
  Transaction,
  TransactionType,
} from './types/fundmate';
import {
  createGroup,
  ensureFirstFundMateGroup,
  fetchGroupWorkspaceData,
  fetchMyJoinRequests,
  fetchPlatformAdminStatus,
  fetchUserGroups,
  fetchUserNotifications,
  fetchUserProfile,
  resetOptionalTableCache,
  submitJoinRequestByCode,
  subscribeToGroupRealtime,
} from './services/fundmateApi';
import { SupabaseSetupScreen } from './components/setup/SupabaseSetupScreen';
import { AuthScreen } from './components/auth/AuthScreen';
import { GroupOnboarding } from './components/groups/GroupOnboarding';
import { AppShell } from './components/layout/AppShell';
import { DashboardView } from './components/dashboard/DashboardView';
import { AccountsView } from './components/accounts/AccountsView';
import { TransactionsView } from './components/transactions/TransactionsView';
import { TransactionModal } from './components/transactions/TransactionModal';
import { MembersView } from './components/members/MembersView';
import { BusinessesView } from './components/businesses/BusinessesView';
import { SavingsView } from './components/savings/SavingsView';
import { LoansView } from './components/loans/LoansView';
import { ReportsView } from './components/reports/ReportsView';
import { AdminView } from './components/admin/AdminView';
import { NotificationsView } from './components/notifications/NotificationsView';
import { ProfileView } from './components/profile/ProfileView';
import { Modal } from './components/common/Modal';
import { formatSupabaseError } from './utils/supabaseError';
import {
  navigateToTabHash,
  readStoredGroupId,
  resolveTabFromLocation,
  writeStoredGroupId,
} from './utils/navigation';
import {
  canAccessAdminConsole,
  canApproveRole,
  DEFAULT_PLATFORM_ADMIN_STATUS,
  isGroupAdminRole,
  isVerifiedSuperAdmin,
  resolveEffectiveMemberRole,
} from './utils/groupRoles';

function FundMateWorkspace() {
  const { lang, setLang, t } = useLanguage();
  const [configured, setConfigured] = useState<boolean>(() => isSupabaseConfigured());
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [platformAdminStatus, setPlatformAdminStatus] = useState<PlatformAdminStatus>(
    DEFAULT_PLATFORM_ADMIN_STATUS
  );
  const [groups, setGroups] = useState<Group[]>([]);
  const [memberships, setMemberships] = useState<GroupMember[]>([]);
  const [myRequests, setMyRequests] = useState<GroupJoinRequest[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string>('');
  const [activeTab, setActiveTabState] = useState<AppTab>(() => resolveTabFromLocation());

  // Workspace data
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [joinRequests, setJoinRequests] = useState<GroupJoinRequest[]>([]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [businessTransactions, setBusinessTransactions] = useState<BusinessTransaction[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [savingsContributions, setSavingsContributions] = useState<SavingsContribution[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loanPayments, setLoanPayments] = useState<LoanPayment[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [missingTables, setMissingTables] = useState<string[]>([]);

  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [bootstrappingGroup, setBootstrappingGroup] = useState(false);
  const [baseDataUserId, setBaseDataUserId] = useState<string | null>(null);
  const [newlyCreatedGroupName, setNewlyCreatedGroupName] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);

  // Quick Modals
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txModalType, setTxModalType] = useState<TransactionType>('deposit');
  const [groupModalOpen, setGroupModalOpen] = useState(false);

  // Create / Join inside existing session modal
  const [groupModalMode, setGroupModalMode] = useState<'create' | 'join'>('create');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [joinInviteCode, setJoinInviteCode] = useState('');
  const [joinNote, setJoinNote] = useState('');
  const [groupActionBusy, setGroupActionBusy] = useState(false);
  const [groupActionError, setGroupActionError] = useState<string | null>(null);

  const supabase = useMemo(() => (configured ? getSupabaseClient() : null), [configured]);
  const userId = session?.user?.id ?? null;
  const langRef = useRef(lang);
  langRef.current = lang;
  const bootstrapAttemptedUserRef = useRef<string | null>(null);
  const bootstrapInFlightRef = useRef(false);

  const navigateTo = useCallback((tab: AppTab) => {
    setActiveTabState(tab);
    navigateToTabHash(tab);
  }, []);

  // Keep React activeTab synced with browser Back/Forward and hash changes
  useEffect(() => {
    const syncFromLocation = () => {
      setActiveTabState(resolveTabFromLocation());
    };
    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, []);

  // Ensure URL hash reflects the resolved tab once authenticated
  useEffect(() => {
    if (!session?.user) return;
    navigateToTabHash(activeTab, true);
  }, [session?.user, activeTab]);

  // Keep browser document.title synced with current page and language
  useEffect(() => {
    if (!session?.user) {
      document.title = t.appName;
      return;
    }
    const tabTitleMap: Record<AppTab, string> = {
      dashboard: t.nav.dashboard,
      accounts: t.nav.accounts,
      transactions: t.nav.transactions,
      businesses: t.nav.businesses,
      savings: t.nav.savings,
      loans: t.nav.loans,
      reports: t.nav.reports,
      members: t.nav.members,
      admin: t.nav.admin,
      notifications: t.nav.notifications,
      profile: t.nav.profile,
    };
    document.title = `${tabTitleMap[activeTab]} — ${t.appName}`;
  }, [session?.user, activeTab, t]);

  // Listen to Supabase Auth session
  useEffect(() => {
    if (!supabase) {
      setSession(null);
      setAuthReady(true);
      return;
    }

    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session ?? null);
        setAuthReady(true);
      })
      .catch((err) => {
        if (!active) return;
        console.warn('Supabase session initialization warning:', err);
        setSession(null);
        setAuthReady(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession ?? null);
      setAuthReady(true);
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecoveryMode(true);
        setActiveTabState('profile');
        navigateToTabHash('profile');
      } else if (event === 'SIGNED_OUT') {
        setPasswordRecoveryMode(false);
      }
      if (
        (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') &&
        nextSession?.user?.id
      ) {
        void fetchPlatformAdminStatus(supabase, nextSession.user.id).then((status) => {
          setPlatformAdminStatus(status);
        });
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [supabase]);

  const loadUserBaseData = useCallback(
    async (preferredGroupId?: string) => {
      if (!supabase || !userId) return;
      try {
        const [prof, adminStat, userGroupsData, reqs, userNotifs] = await Promise.all([
          fetchUserProfile(supabase, userId),
          fetchPlatformAdminStatus(supabase, userId),
          fetchUserGroups(supabase, userId),
          fetchMyJoinRequests(supabase, userId),
          fetchUserNotifications(supabase, userId),
        ]);

        setPlatformAdminStatus(adminStat);

        if (prof) {
          setProfile(prof);
          if (prof.preferred_language === 'bn' || prof.preferred_language === 'en') {
            setLang(prof.preferred_language);
          }
        }

        let resolvedGroups = userGroupsData.groups;
        let resolvedMemberships = userGroupsData.memberships;

        setMyRequests(reqs);
        setNotifications(userNotifs);
        if (userGroupsData.memberError) {
          setWorkspaceError(
            `[group_members] ${formatSupabaseError(
              userGroupsData.memberError,
              langRef.current,
              userGroupsData.memberError.message
            )}`
          );
        } else {
          setWorkspaceError(null);
        }

        // Automatically create "FundMate Main Group" for the currently authenticated user
        // if they do not have any groups yet (guarded to never create duplicates).
        if (
          !preferredGroupId &&
          resolvedGroups.length === 0 &&
          bootstrapAttemptedUserRef.current !== userId &&
          !bootstrapInFlightRef.current
        ) {
          bootstrapAttemptedUserRef.current = userId;
          bootstrapInFlightRef.current = true;
          setBootstrappingGroup(true);
          try {
            const bootstrapped = await ensureFirstFundMateGroup(supabase, userId);
            resolvedGroups = bootstrapped.groups;
            resolvedMemberships = bootstrapped.memberships;
            if (bootstrapped.created) {
              setNewlyCreatedGroupName(bootstrapped.group.name);
            }
          } catch (bootstrapErr) {
            setWorkspaceError(
              formatSupabaseError(bootstrapErr, langRef.current, 'Unable to create FundMate Main Group.')
            );
          } finally {
            bootstrapInFlightRef.current = false;
            setBootstrappingGroup(false);
          }
        }

        setGroups(resolvedGroups);
        setMemberships(resolvedMemberships);

        setActiveGroupId((current) => {
          if (preferredGroupId && resolvedGroups.some((g) => g.id === preferredGroupId)) {
            return preferredGroupId;
          }
          if (current && resolvedGroups.some((g) => g.id === current)) {
            return current;
          }
          const storedId = readStoredGroupId(userId);
          if (storedId && resolvedGroups.some((g) => g.id === storedId)) {
            return storedId;
          }
          return resolvedGroups[0]?.id || '';
        });
      } catch (err) {
        setWorkspaceError(formatSupabaseError(err, langRef.current, 'Unable to load groups.'));
      } finally {
        setBaseDataUserId(userId);
      }
    },
    [supabase, userId, setLang]
  );

  useEffect(() => {
    setPlatformAdminStatus({
      ...DEFAULT_PLATFORM_ADMIN_STATUS,
      user_id: userId ?? null,
      verification_state: userId ? 'loading' : 'verified',
      verification_error: null,
    });
    setBaseDataUserId(null);
    setProfile(null);
    setGroups([]);
    setMemberships([]);
    setMyRequests([]);
    setActiveGroupId('');
    setAccounts([]);
    setTransactions([]);
    setMembers([]);
    setJoinRequests([]);
    setBusinesses([]);
    setBusinessTransactions([]);
    setSavingsGoals([]);
    setSavingsContributions([]);
    setLoans([]);
    setLoanPayments([]);
    setNotifications([]);
    setAuditLogs([]);
    setMissingTables([]);
    setWorkspaceError(null);
    if (userId) {
      void loadUserBaseData();
    }
  }, [userId, loadUserBaseData]);

  useEffect(() => {
    if (userId && activeGroupId) {
      writeStoredGroupId(userId, activeGroupId);
    }
  }, [userId, activeGroupId]);

  const loadWorkspace = useCallback(async () => {
    if (!supabase || !userId || !activeGroupId) return;
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const data = await fetchGroupWorkspaceData(
        supabase,
        activeGroupId,
        userId,
        session?.user?.email || undefined
      );
      setAccounts(data.accounts);
      setTransactions(data.transactions);
      setMembers(data.members);
      setJoinRequests(data.joinRequests);
      setBusinesses(data.businesses);
      setBusinessTransactions(data.businessTransactions);
      setSavingsGoals(data.savingsGoals);
      setSavingsContributions(data.savingsContributions);
      setLoans(data.loans);
      setLoanPayments(data.loanPayments);
      setNotifications(data.notifications);
      setAuditLogs(data.auditLogs);
      setMissingTables(data.missingTables);

      const surfacedError = data.coreErrors[0] || data.optionalErrors[0];
      if (surfacedError) {
        setWorkspaceError(
          `[${surfacedError.table}] ${formatSupabaseError(
            surfacedError,
            langRef.current,
            surfacedError.message
          )}`
        );
      }
    } catch (err) {
      setWorkspaceError(formatSupabaseError(err, langRef.current, 'Unable to sync group ledger.'));
    } finally {
      setLoadingWorkspace(false);
    }
  }, [supabase, userId, activeGroupId, session?.user?.email]);

  useEffect(() => {
    if (!activeGroupId || !supabase || !userId) return;
    void loadWorkspace();
    const unsubscribe = subscribeToGroupRealtime(supabase, activeGroupId, userId, () => {
      void loadWorkspace();
    });
    return () => {
      unsubscribe();
    };
  }, [activeGroupId, supabase, userId, loadWorkspace]);

  // 1. Setup Screen if Supabase config is missing
  if (!configured || !supabase) {
    return <SupabaseSetupScreen onConfigured={() => setConfigured(true)} />;
  }

  // 2. Loading auth check
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{t.common.loading}</p>
      </div>
    );
  }

  // 3. Auth Screen if unauthenticated
  if (!session?.user) {
    return <AuthScreen supabase={supabase} onDisconnected={() => setConfigured(false)} />;
  }

  const user = session.user;
  const activeGroup = groups.find((g) => g.id === activeGroupId) || null;
  const activeMembership =
    memberships.find((m) => m.group_id === activeGroupId) ||
    members.find((m) => m.group_id === activeGroupId && m.user_id === user.id) ||
    null;
  const currentUserRole = resolveEffectiveMemberRole(
    activeGroup?.created_by,
    user.id,
    activeMembership?.role
  );
  const isAdmin = isGroupAdminRole(activeGroup?.created_by, user.id, activeMembership?.role);
  const canApprove = canApproveRole(activeGroup?.created_by, user.id, activeMembership?.role);
  const isSuperAdmin = isVerifiedSuperAdmin(platformAdminStatus, user.id);
  const isPrimarySuperAdmin = isSuperAdmin && platformAdminStatus.is_primary;
  const canViewAdminConsole = canAccessAdminConsole(canApprove, platformAdminStatus, user.id);
  const unreadNotifications = notifications.filter((n) => !n.is_read).length;
  const pendingCount =
    transactions.filter((tx) => tx.status === 'pending').length +
    businessTransactions.filter((b) => b.status === 'pending').length +
    (isAdmin ? joinRequests.filter((r) => r.status === 'pending').length : 0);

  const userLabel = profile?.full_name || user.email || 'Member';

  const handleRefreshAdminStatus = async () => {
    const status = await fetchPlatformAdminStatus(supabase, user.id);
    setPlatformAdminStatus(status);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    bootstrapAttemptedUserRef.current = null;
    bootstrapInFlightRef.current = false;
    setBaseDataUserId(null);
    setNewlyCreatedGroupName(null);
    setPlatformAdminStatus(DEFAULT_PLATFORM_ADMIN_STATUS);
    setGroups([]);
    setMemberships([]);
    setMyRequests([]);
    setActiveGroupId('');
    setProfile(null);
    setAccounts([]);
    setTransactions([]);
    setMembers([]);
    setJoinRequests([]);
    setBusinesses([]);
    setBusinessTransactions([]);
    setSavingsGoals([]);
    setSavingsContributions([]);
    setLoans([]);
    setLoanPayments([]);
    setNotifications([]);
    setAuditLogs([]);
    setMissingTables([]);
    setPasswordRecoveryMode(false);
  };

  const handleGroupModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroupActionError(null);
    setGroupActionBusy(true);
    try {
      if (groupModalMode === 'create') {
        const created = await createGroup(supabase, {
          name: newGroupName,
          description: newGroupDesc,
          userId: user.id,
        });
        setNewGroupName('');
        setNewGroupDesc('');
        setGroupModalOpen(false);
        setNewlyCreatedGroupName(created.name);
        await loadUserBaseData(created.id);
      } else {
        await submitJoinRequestByCode(supabase, {
          inviteCode: joinInviteCode,
          userId: user.id,
          message: joinNote,
        });
        setJoinInviteCode('');
        setJoinNote('');
        setGroupModalOpen(false);
        await loadUserBaseData();
      }
    } catch (err) {
      setGroupActionError(formatSupabaseError(err, lang, 'Group request failed.'));
    } finally {
      setGroupActionBusy(false);
    }
  };

  return (
    <AppShell
      activeTab={activeTab}
      onSelectTab={navigateTo}
      groups={groups}
      activeGroupId={activeGroupId}
      onSelectGroup={setActiveGroupId}
      onOpenGroupSwitchModal={() => {
        setGroupActionError(null);
        setGroupModalOpen(true);
      }}
      onRefresh={() => {
        resetOptionalTableCache();
        if (activeGroup) {
          void Promise.all([
            loadWorkspace(),
            fetchPlatformAdminStatus(supabase, user.id).then((status) => {
              setPlatformAdminStatus(status);
            }),
          ]);
        } else {
          void loadUserBaseData();
        }
      }}
      refreshing={loadingWorkspace || bootstrappingGroup}
      unreadNotifications={unreadNotifications}
      pendingCount={pendingCount}
      canApprove={canViewAdminConsole}
      userLabel={userLabel}
      currentUserRole={activeGroup ? currentUserRole : null}
      isPrimarySuperAdmin={isPrimarySuperAdmin}
    >
      {workspaceError && (
        <div className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{workspaceError}</span>
        </div>
      )}

      {baseDataUserId !== user.id || bootstrappingGroup ? (
        <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">{t.common.loading}</div>
      ) : !activeGroup ? (
        <>
          {activeTab === 'admin' &&
            (isSuperAdmin ||
              platformAdminStatus.verification_state === 'loading' ||
              platformAdminStatus.verification_state === 'error') && (
            <AdminView
              supabase={supabase}
              currentUserId={user.id}
              canApprove={false}
              isAdmin={false}
              hasActiveGroup={false}
              platformAdminStatus={platformAdminStatus}
              accounts={[]}
              transactions={[]}
              businesses={[]}
              businessTransactions={[]}
              joinRequests={[]}
              auditLogs={[]}
              memberCount={0}
              onNavigate={navigateTo}
              onRefresh={loadUserBaseData}
              onRefreshAdminStatus={handleRefreshAdminStatus}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              supabase={supabase}
              userId={user.id}
              notifications={notifications}
              onNavigate={navigateTo}
              onRefresh={loadUserBaseData}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              supabase={supabase}
              userId={user.id}
              userEmail={user.email || ''}
              profile={profile}
              platformAdminStatus={platformAdminStatus}
              groups={groups}
              memberships={memberships}
              activeGroupId={activeGroupId}
              onSelectGroup={setActiveGroupId}
              onNavigate={navigateTo}
              onProfileUpdated={setProfile}
              onRefreshAdminStatus={handleRefreshAdminStatus}
              passwordRecoveryActive={passwordRecoveryMode}
              onDismissRecovery={() => setPasswordRecoveryMode(false)}
              onSignOut={() => void handleSignOut()}
              onDisconnected={() => setConfigured(false)}
            />
          )}

          {activeTab !== 'notifications' &&
            activeTab !== 'profile' &&
            !(
              activeTab === 'admin' &&
              (isSuperAdmin ||
                platformAdminStatus.verification_state === 'loading' ||
                platformAdminStatus.verification_state === 'error')
            ) && (
            <GroupOnboarding
              supabase={supabase}
              userId={user.id}
              myRequests={myRequests}
              onGroupReady={(gid) => loadUserBaseData(gid)}
            />
          )}
        </>
      ) : (
        <>
          {loadingWorkspace && accounts.length === 0 && transactions.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">{t.common.loading}</div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  groupName={activeGroup.name}
                  inviteCode={activeGroup.invite_code}
                  currentUserRole={currentUserRole}
                  newlyCreatedGroupName={newlyCreatedGroupName}
                  onDismissCreatedNotice={() => setNewlyCreatedGroupName(null)}
                  accounts={accounts}
                  transactions={transactions}
                  businesses={businesses}
                  businessTransactions={businessTransactions}
                  savingsGoals={savingsGoals}
                  loans={loans}
                  canApprove={canApprove}
                  onNavigate={navigateTo}
                  onQuickTransaction={(type) => {
                    setTxModalType(type);
                    setTxModalOpen(true);
                  }}
                />
              )}

              {activeTab === 'accounts' && (
                <AccountsView
                  supabase={supabase}
                  groupId={activeGroup.id}
                  userId={user.id}
                  accounts={accounts}
                  canManage={canApprove}
                  onQuickTransaction={(type) => {
                    setTxModalType(type);
                    setTxModalOpen(true);
                  }}
                  onAccountSaved={(saved) => {
                    setAccounts((prev) => {
                      const exists = prev.some((a) => a.id === saved.id);
                      return exists ? prev.map((a) => (a.id === saved.id ? saved : a)) : [...prev, saved];
                    });
                  }}
                  onRefresh={loadWorkspace}
                />
              )}

              {activeTab === 'transactions' && (
                <TransactionsView
                  supabase={supabase}
                  userId={user.id}
                  accounts={accounts}
                  transactions={transactions}
                  canApprove={canApprove}
                  onOpenNew={(type = 'deposit') => {
                    setTxModalType(type);
                    setTxModalOpen(true);
                  }}
                  onRefresh={loadWorkspace}
                />
              )}

              {activeTab === 'businesses' && (
                <BusinessesView
                  supabase={supabase}
                  groupId={activeGroup.id}
                  userId={user.id}
                  canApprove={canApprove}
                  accounts={accounts}
                  businesses={businesses}
                  businessTransactions={businessTransactions}
                  onRefresh={loadWorkspace}
                />
              )}

              {activeTab === 'savings' && (
                <SavingsView
                  supabase={supabase}
                  groupId={activeGroup.id}
                  userId={user.id}
                  canManage={canApprove}
                  accounts={accounts}
                  members={members}
                  savingsGoals={savingsGoals}
                  savingsContributions={savingsContributions}
                  contributionsTableMissing={missingTables.includes('savings_contributions')}
                  onRefresh={loadWorkspace}
                />
              )}

              {activeTab === 'loans' && (
                <LoansView
                  supabase={supabase}
                  groupId={activeGroup.id}
                  userId={user.id}
                  canManage={canApprove}
                  accounts={accounts}
                  loans={loans}
                  loanPayments={loanPayments}
                  paymentsTableMissing={missingTables.includes('loan_payments')}
                  onRefresh={loadWorkspace}
                />
              )}

              {activeTab === 'reports' && (
                <ReportsView
                  groupName={activeGroup.name}
                  accounts={accounts}
                  transactions={transactions}
                  members={members}
                  businesses={businesses}
                  businessTransactions={businessTransactions}
                  savingsGoals={savingsGoals}
                  loans={loans}
                />
              )}

              {activeTab === 'members' && (
                <MembersView
                  supabase={supabase}
                  group={activeGroup}
                  currentUserId={user.id}
                  isAdmin={isAdmin}
                  members={members}
                  joinRequests={joinRequests}
                  joinRequestsTableMissing={missingTables.includes('group_join_requests')}
                  onRefresh={loadWorkspace}
                  onGroupUpdated={() => loadUserBaseData(activeGroup.id)}
                />
              )}

              {activeTab === 'admin' && (
                <AdminView
                  supabase={supabase}
                  currentUserId={user.id}
                  canApprove={canApprove}
                  isAdmin={isAdmin}
                  hasActiveGroup={true}
                  platformAdminStatus={platformAdminStatus}
                  accounts={accounts}
                  transactions={transactions}
                  businesses={businesses}
                  businessTransactions={businessTransactions}
                  joinRequests={joinRequests}
                  auditLogs={auditLogs}
                  joinRequestsTableMissing={missingTables.includes('group_join_requests')}
                  memberCount={members.length}
                  onNavigate={navigateTo}
                  onRefresh={loadWorkspace}
                  onRefreshAdminStatus={handleRefreshAdminStatus}
                />
              )}

              {activeTab === 'notifications' && (
                <NotificationsView
                  supabase={supabase}
                  userId={user.id}
                  notifications={notifications}
                  onNavigate={navigateTo}
                  onRefresh={loadWorkspace}
                />
              )}

              {activeTab === 'profile' && (
                <ProfileView
                  supabase={supabase}
                  userId={user.id}
                  userEmail={user.email || ''}
                  profile={profile}
                  platformAdminStatus={platformAdminStatus}
                  groups={groups}
                  memberships={memberships}
                  activeGroupId={activeGroupId}
                  onSelectGroup={setActiveGroupId}
                  onNavigate={navigateTo}
                  onProfileUpdated={setProfile}
                  onRefreshAdminStatus={handleRefreshAdminStatus}
                  passwordRecoveryActive={passwordRecoveryMode}
                  onDismissRecovery={() => setPasswordRecoveryMode(false)}
                  onSignOut={() => void handleSignOut()}
                  onDisconnected={() => setConfigured(false)}
                />
              )}
            </>
          )}

          <TransactionModal
            open={txModalOpen}
            onClose={() => setTxModalOpen(false)}
            supabase={supabase}
            groupId={activeGroup.id}
            userId={user.id}
            accounts={accounts}
            businesses={businesses}
            transactions={transactions}
            initialType={txModalType}
            onSuccess={loadWorkspace}
          />
        </>
      )}

      {/* Create or Join Another Group Modal */}
      <Modal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        title={`${t.group.createGroup} / ${t.group.joinGroup}`}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setGroupModalMode('create')}
              className={`min-h-[44px] rounded-xl border text-xs font-medium ${
                groupModalMode === 'create'
                  ? 'bg-[#0A192F] dark:bg-[#1D4ED8] text-white border-[#0A192F] dark:border-[#1D4ED8]'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              {t.group.createGroup}
            </button>
            <button
              type="button"
              onClick={() => setGroupModalMode('join')}
              className={`min-h-[44px] rounded-xl border text-xs font-medium ${
                groupModalMode === 'join'
                  ? 'bg-[#0A192F] dark:bg-[#1D4ED8] text-white border-[#0A192F] dark:border-[#1D4ED8]'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              {t.group.joinGroup}
            </button>
          </div>

          <form onSubmit={handleGroupModalSubmit} className="space-y-4">
            {groupModalMode === 'create' ? (
              <>
                <div>
                  <label htmlFor="modal-group-name" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                    {t.group.groupName}
                  </label>
                  <input
                    id="modal-group-name"
                    type="text"
                    required
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="modal-group-desc" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                    {t.group.groupDesc}
                  </label>
                  <textarea
                    id="modal-group-desc"
                    rows={2}
                    value={newGroupDesc}
                    onChange={(e) => setNewGroupDesc(e.target.value)}
                    className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label htmlFor="modal-invite-code" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                    {t.group.inviteCode} / Group ID
                  </label>
                  <input
                    id="modal-invite-code"
                    type="text"
                    required
                    value={joinInviteCode}
                    onChange={(e) => setJoinInviteCode(e.target.value)}
                    placeholder="Group ID (UUID) or FM-XXXXXX"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="modal-join-note" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                    {t.group.joinMessage}
                  </label>
                  <textarea
                    id="modal-join-note"
                    rows={2}
                    value={joinNote}
                    onChange={(e) => setJoinNote(e.target.value)}
                    className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </>
            )}

            {groupActionError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {groupActionError}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setGroupModalOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                {t.common.cancel}
              </button>
              <button
                type="submit"
                disabled={groupActionBusy}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-sm font-medium"
              >
                {groupActionBusy
                  ? t.common.loading
                  : groupModalMode === 'create'
                  ? t.group.createSubmit
                  : t.group.submitJoin}
              </button>
            </div>
          </form>
        </div>
      </Modal>
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <ThemeProvider>
          <FundMateWorkspace />
        </ThemeProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
