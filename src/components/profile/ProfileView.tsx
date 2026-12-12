import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  KeyRound,
  LogOut,
  Moon,
  RefreshCw,
  Settings2,
  Shield,
  Sun,
  User,
  Users,
} from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import { useTheme } from '../../i18n/ThemeContext';
import type { AppTab, Group, GroupMember, PlatformAdminStatus, Profile } from '../../types/fundmate';
import { upsertUserProfile } from '../../services/fundmateApi';
import { clearSupabaseConfig, getSupabaseConfig } from '../../lib/supabase';
import { formatSupabaseError } from '../../utils/supabaseError';
import { isVerifiedSuperAdmin, resolveEffectiveMemberRole } from '../../utils/groupRoles';

interface ProfileViewProps {
  supabase: SupabaseClient;
  userId: string;
  userEmail: string;
  profile: Profile | null;
  platformAdminStatus?: PlatformAdminStatus | null;
  onRefreshAdminStatus?: () => Promise<void> | void;
  groups: Group[];
  memberships: GroupMember[];
  activeGroupId: string;
  onSelectGroup: (groupId: string) => void;
  onNavigate: (tab: AppTab) => void;
  onProfileUpdated: (p: Profile) => void;
  passwordRecoveryActive?: boolean;
  onDismissRecovery?: () => void;
  onSignOut: () => void;
  onDisconnected: () => void;
}

export function ProfileView({
  supabase,
  userId,
  userEmail,
  profile,
  platformAdminStatus = null,
  onRefreshAdminStatus,
  groups,
  memberships,
  activeGroupId,
  onSelectGroup,
  onNavigate,
  onProfileUpdated,
  passwordRecoveryActive = false,
  onDismissRecovery,
  onSignOut,
  onDisconnected,
}: ProfileViewProps) {
  const { lang, setLang, t } = useLanguage();
  const { theme, setTheme } = useTheme();
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [refreshingAdmin, setRefreshingAdmin] = useState(false);

  const configSource = getSupabaseConfig().source;
  const verifiedAdmin = isVerifiedSuperAdmin(platformAdminStatus, userId);

  useEffect(() => {
    setFullName(profile?.full_name || '');
    setPhone(profile?.phone || '');
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      const updated = await upsertUserProfile(supabase, {
        id: userId,
        full_name: fullName.trim() || null,
        phone: phone.trim() || null,
      });
      onProfileUpdated(updated);
      setSaved(true);
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to save profile.'));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    setPasswordError(null);
    setPasswordSaved(false);

    if (newPassword.length < 6) {
      setPasswordError(
        lang === 'bn' ? 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' : 'Password must be at least 6 characters.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(
        lang === 'bn' ? 'নতুন পাসওয়ার্ড ও নিশ্চিত পাসওয়ার্ড মিলছে না।' : 'Passwords do not match.'
      );
      return;
    }

    setSavingPassword(true);
    try {
      const { error: updateErr } = await supabase.auth.updateUser({ password: newPassword });
      if (updateErr) throw updateErr;
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSaved(true);
      onDismissRecovery?.();
    } catch (err) {
      setPasswordError(formatSupabaseError(err, lang, 'Unable to update password.'));
    } finally {
      setSavingPassword(false);
    }
  };

  const handleRefreshAdmin = async () => {
    if (!onRefreshAdminStatus || refreshingAdmin) return;
    setRefreshingAdmin(true);
    try {
      await Promise.resolve(onRefreshAdminStatus());
    } finally {
      setRefreshingAdmin(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{t.profile.title}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.profile.subtitle}</p>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800 flex-wrap">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-[#0A192F] dark:bg-[#1D4ED8] text-white flex items-center justify-center font-display font-bold text-lg">
              {(fullName || userEmail || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div>
              <p className="font-display text-base font-bold text-slate-900 dark:text-white">{fullName || userEmail}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{userEmail}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {verifiedAdmin && platformAdminStatus && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D4ED8] dark:text-blue-400">
                <Shield className="w-3.5 h-3.5" />
                <span>
                  {platformAdminStatus.is_primary ? t.admin.primarySuperAdmin : t.admin.superAdmin}
                </span>
              </div>
            )}
            {onRefreshAdminStatus && (
              <button
                type="button"
                disabled={refreshingAdmin}
                onClick={handleRefreshAdmin}
                className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingAdmin ? 'animate-spin' : ''}`} />
                <span>{t.admin.refreshAdminStatus}</span>
              </button>
            )}
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label htmlFor="prof-name" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.auth.fullName}
            </label>
            <div className="relative">
              <input
                id="prof-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
            </div>
          </div>

          <div>
            <label htmlFor="prof-phone" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.auth.phone}
            </label>
            <input
              id="prof-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+880 1XXX-XXXXXX"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.profile.language}
              </label>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`flex-1 min-h-[38px] text-xs font-medium rounded-lg transition-colors ${
                    lang === 'en'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLang('bn')}
                  className={`flex-1 min-h-[38px] text-xs font-medium rounded-lg transition-colors ${
                    lang === 'bn'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  বাংলা
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.profile.theme}
              </label>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`flex-1 min-h-[38px] text-xs font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 ${
                    theme === 'light'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  <span>{t.profile.lightMode}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`flex-1 min-h-[38px] text-xs font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 ${
                    theme === 'dark'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>{t.profile.darkMode}</span>
                </button>
              </div>
            </div>

            <div>
              <p className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">{t.profile.timezone}</p>
              <div className="h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <Globe className="w-4 h-4 text-[#0A192F] dark:text-blue-400 shrink-0" />
                <span>Asia/Dhaka · BDT (৳)</span>
              </div>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {saved && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t.profile.saved}</span>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-[#1e40af] text-white text-sm font-medium"
            >
              {saving ? t.common.loading : t.profile.saveProfile}
            </button>

            <div className="flex items-center gap-2">
              {configSource === 'local' && (
                <button
                  type="button"
                  onClick={() => {
                    clearSupabaseConfig();
                    onDisconnected();
                  }}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <Settings2 className="w-4 h-4" />
                  <span>{t.setup.resetConfig}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-sm font-medium inline-flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>{t.auth.signOut}</span>
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Account Security: Password Update */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#0A192F] dark:text-blue-400" />
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
            {t.profile.securityTitle}
          </h2>
        </div>

        {passwordRecoveryActive && (
          <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200">
            {t.profile.recoveryNotice}
          </div>
        )}

        <form onSubmit={handleUpdatePassword} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prof-new-pw" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.profile.newPassword}
              </label>
              <input
                id="prof-new-pw"
                type="password"
                autoComplete="new-password"
                minLength={6}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="prof-confirm-pw" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.profile.confirmPassword}
              </label>
              <input
                id="prof-confirm-pw"
                type="password"
                autoComplete="new-password"
                minLength={6}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {passwordError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{passwordError}</span>
            </div>
          )}

          {passwordSaved && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t.profile.passwordUpdated}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={savingPassword}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-[#1e40af] disabled:opacity-60 text-white text-sm font-medium"
          >
            {savingPassword ? t.common.loading : t.profile.updatePassword}
          </button>
        </form>
      </section>

      {groups.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0A192F] dark:text-blue-400" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">{t.profile.myGroups}</h2>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {groups.map((grp) => {
              const storedRole = memberships.find((m) => m.group_id === grp.id)?.role;
              const role = resolveEffectiveMemberRole(grp.created_by, userId, storedRole);
              const isSelected = grp.id === activeGroupId;
              return (
                <div key={grp.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{grp.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {t.members.roles[role]} · {grp.invite_code || grp.id.slice(0, 8)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectGroup(grp.id);
                      onNavigate('dashboard');
                    }}
                    className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-medium ${
                      isSelected
                        ? 'bg-[#1D4ED8] text-white'
                        : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {isSelected ? t.common.active : t.nav.dashboard}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
