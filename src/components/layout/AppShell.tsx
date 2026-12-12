import React, { useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Briefcase,
  Globe,
  HandCoins,
  LayoutDashboard,
  Menu,
  Moon,
  PiggyBank,
  PlusCircle,
  RefreshCw,
  Shield,
  Sun,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useTheme } from '../../i18n/ThemeContext';
import type { AppTab, Group, MemberRole } from '../../types/fundmate';

interface AppShellProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  groups: Group[];
  activeGroupId: string;
  onSelectGroup: (groupId: string) => void;
  onOpenGroupSwitchModal: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  unreadNotifications: number;
  pendingCount: number;
  canApprove: boolean;
  userLabel: string;
  currentUserRole?: MemberRole | null;
  isPrimarySuperAdmin?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  activeTab,
  onSelectTab,
  groups,
  activeGroupId,
  onSelectGroup,
  onOpenGroupSwitchModal,
  onRefresh,
  refreshing = false,
  unreadNotifications,
  pendingCount,
  canApprove,
  userLabel,
  currentUserRole,
  isPrimarySuperAdmin = false,
  children,
}: AppShellProps) {
  const { lang, toggleLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const [moreOpen, setMoreOpen] = useState(false);
  const activeGroup = groups.find((g) => g.id === activeGroupId) || null;
  const activeRoleLabel = currentUserRole
    ? t.members.roles[currentUserRole] || currentUserRole
    : isPrimarySuperAdmin
    ? t.admin.primarySuperAdmin
    : null;

  const navItems: Array<{ id: AppTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
    { id: 'accounts', label: t.nav.accounts, icon: Wallet },
    { id: 'transactions', label: t.nav.transactions, icon: ArrowLeftRight },
    { id: 'businesses', label: t.nav.businesses, icon: Briefcase },
    { id: 'savings', label: t.nav.savings, icon: PiggyBank },
    { id: 'loans', label: t.nav.loans, icon: HandCoins },
    { id: 'reports', label: t.nav.reports, icon: BarChart3 },
    { id: 'members', label: t.nav.members, icon: Users },
    ...(canApprove ? [{ id: 'admin' as AppTab, label: t.nav.admin, icon: Shield, badge: pendingCount }] : []),
    { id: 'notifications', label: t.nav.notifications, icon: Bell, badge: unreadNotifications },
    { id: 'profile', label: t.nav.profile, icon: User },
  ];

  const primaryMobileTabs: AppTab[] = ['dashboard', 'accounts', 'transactions', 'reports'];

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex flex-col lg:flex-row">
      {/* Desktop Midnight Navy Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0A192F] text-white border-r border-white/10">
        <button
          type="button"
          onClick={() => onSelectTab('dashboard')}
          className="h-16 px-5 flex items-center gap-3 border-b border-white/10 text-left hover:bg-white/5 transition-colors"
        >
          <div className="w-9 h-9 rounded-xl bg-[#1D4ED8] flex items-center justify-center font-display font-bold text-lg">
            F
          </div>
          <span className="font-display font-bold text-lg tracking-tight whitespace-nowrap">{t.appName}</span>
        </button>

        {/* Group Selector in Sidebar */}
        {groups.length > 0 && (
          <div className="p-4 border-b border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="desktop-group-select" className="block text-[11px] font-medium text-slate-400">
                {t.group.selectGroup}
              </label>
              {activeRoleLabel && (
                <span className="text-[11px] font-semibold text-blue-300 truncate">{activeRoleLabel}</span>
              )}
            </div>
            <select
              id="desktop-group-select"
              value={activeGroupId}
              onChange={(e) => onSelectGroup(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[#0F2547] border border-white/15 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onOpenGroupSwitchModal}
              className="w-full py-1.5 text-left text-xs text-blue-300 hover:text-white inline-flex items-center gap-1.5"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>{t.group.createGroup} / {t.group.joinGroup}</span>
            </button>
          </div>
        )}

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-medium flex items-center justify-between gap-3 transition-colors ${
                  active ? 'bg-[#1D4ED8] text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="font-mono-nums text-xs font-semibold text-amber-300">{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 flex items-center justify-between gap-2 text-xs text-slate-300">
          <span className="truncate">{userLabel}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.profile.lightMode : t.profile.darkMode}
              title={theme === 'dark' ? t.profile.lightMode : t.profile.darkMode}
              className="p-1.5 rounded-lg border border-white/20 hover:bg-white/10 text-white"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={toggleLang}
              className="px-2.5 py-1 rounded-lg border border-white/20 hover:bg-white/10 text-white whitespace-nowrap shrink-0"
            >
              {lang === 'en' ? 'বাংলা' : 'EN'}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar (Compact on mobile <= 56px, clean 3-zone on desktop) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onSelectTab('dashboard')}
              aria-label={t.nav.dashboard}
              className="lg:hidden w-8 h-8 rounded-lg bg-[#0A192F] dark:bg-[#1D4ED8] text-white flex items-center justify-center font-display font-bold text-sm shrink-0"
            >
              F
            </button>
            {groups.length > 0 ? (
              <div className="lg:hidden min-w-0">
                <select
                  aria-label={t.group.selectGroup}
                  value={activeGroupId}
                  onChange={(e) => onSelectGroup(e.target.value)}
                  className="h-9 max-w-[170px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <span className="font-display font-bold text-base text-slate-900 dark:text-white lg:hidden">{t.appName}</span>
            )}
            <div className="hidden lg:flex items-center gap-2 min-w-0">
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                {navItems.find((n) => n.id === activeTab)?.label || t.appName}
              </span>
              {activeGroup && activeRoleLabel ? (
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  · {activeGroup.name} ({activeRoleLabel})
                </span>
              ) : isPrimarySuperAdmin ? (
                <span className="text-xs text-[#1D4ED8] dark:text-blue-400 font-medium truncate">
                  · {t.admin.primarySuperAdmin}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                aria-label={t.common.refresh}
                title={t.common.refresh}
                className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center"
              >
                <RefreshCw className={`w-4 h-4 text-[#0A192F] dark:text-slate-200 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.profile.lightMode : t.profile.darkMode}
              title={theme === 'dark' ? t.profile.lightMode : t.profile.darkMode}
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-[#0A192F]" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleLang}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-[#0A192F] dark:text-slate-200" />
              <span>{lang === 'en' ? 'বাংলা' : 'English'}</span>
            </button>

            <button
              type="button"
              aria-current={activeTab === 'notifications' ? 'page' : undefined}
              onClick={() => onSelectTab('notifications')}
              aria-label={t.nav.notifications}
              className={`min-h-[40px] min-w-[40px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1.5 relative transition-colors ${
                activeTab === 'notifications'
                  ? 'bg-[#1D4ED8] border-[#1D4ED8] text-white'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Bell className={`w-4 h-4 ${activeTab === 'notifications' ? 'text-white' : 'text-[#0A192F] dark:text-slate-200'}`} />
              {unreadNotifications > 0 && (
                <span
                  className={`font-mono-nums text-xs font-bold ${
                    activeTab === 'notifications' ? 'text-amber-200' : 'text-[#1D4ED8] dark:text-blue-400'
                  }`}
                >
                  {unreadNotifications}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-current={activeTab === 'profile' ? 'page' : undefined}
              onClick={() => onSelectTab('profile')}
              aria-label={t.nav.profile}
              className={`hidden sm:inline-flex min-h-[40px] px-3 rounded-xl text-xs font-medium items-center gap-2 whitespace-nowrap transition-colors ${
                activeTab === 'profile'
                  ? 'bg-[#1D4ED8] text-white'
                  : 'bg-[#0A192F] hover:bg-[#163461] text-white'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span className="max-w-[120px] truncate">{userLabel}</span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-10">{children}</main>
      </div>

      {/* Mobile Bottom Tab Bar (Single compact row for thumb reach) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe">
        <div className="grid grid-cols-5 h-16 items-center">
          {primaryMobileTabs.map((tabId) => {
            const item = navItems.find((n) => n.id === tabId)!;
            const Icon = item.icon;
            const active = activeTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setMoreOpen(false);
                  onSelectTab(tabId);
                }}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-1 px-1 ${
                  active ? 'text-[#1D4ED8] dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium truncate max-w-full">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-1 px-1 ${
              moreOpen || !primaryMobileTabs.includes(activeTab)
                ? 'text-[#1D4ED8] dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {moreOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            <span className="text-[10px] font-medium">{t.nav.more}</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Drawer Sheet */}
      {moreOpen && (
        <div className="lg:hidden fixed inset-0 z-30 bg-slate-950/40 backdrop-blur-sm flex items-end pb-16">
          <div className="w-full bg-white dark:bg-slate-900 rounded-t-3xl border-t border-slate-200 dark:border-slate-800 p-5 space-y-4 max-h-[75vh] overflow-y-auto">
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
            <div className="grid grid-cols-2 gap-2.5">
              {navItems
                .filter((item) => !primaryMobileTabs.includes(item.id))
                .map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        onSelectTab(item.id);
                        setMoreOpen(false);
                      }}
                      className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left text-xs font-semibold flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-[#0A192F] dark:bg-[#1D4ED8] text-white border-[#0A192F] dark:border-[#1D4ED8]'
                          : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span className="font-mono-nums text-xs text-amber-500">{item.badge}</span>
                      )}
                    </button>
                  );
                })}
            </div>

            {groups.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenGroupSwitchModal();
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0A192F] dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-2"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{t.group.createGroup} / {t.group.joinGroup}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
