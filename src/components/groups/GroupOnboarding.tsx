import React, { useState } from 'react';
import { PlusCircle, UserPlus, Clock, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type { GroupJoinRequest } from '../../types/fundmate';
import { createGroup, submitJoinRequestByCode } from '../../services/fundmateApi';
import { formatDhakaDate } from '../../utils/formatters';
import { formatSupabaseError } from '../../utils/supabaseError';
import { FIRST_GROUP_NAME } from '../../utils/groupRoles';

interface GroupOnboardingProps {
  supabase: SupabaseClient;
  userId: string;
  myRequests: GroupJoinRequest[];
  onGroupReady: (groupId?: string) => Promise<void> | void;
}

export function GroupOnboarding({ supabase, userId, myRequests, onGroupReady }: GroupOnboardingProps) {
  const { lang, t } = useLanguage();
  const [groupName, setGroupName] = useState(FIRST_GROUP_NAME);
  const [groupDesc, setGroupDesc] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [joinMessage, setJoinMessage] = useState('');
  const [loadingCreate, setLoadingCreate] = useState(false);
  const [loadingJoin, setLoadingJoin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingCreate) return;
    setError(null);
    setSuccess(null);
    setLoadingCreate(true);
    try {
      const created = await createGroup(supabase, {
        name: groupName,
        description: groupDesc,
        userId,
      });
      setGroupName('');
      setGroupDesc('');
      await Promise.resolve(onGroupReady(created.id));
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to create group.'));
    } finally {
      setLoadingCreate(false);
    }
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingJoin) return;
    setError(null);
    setSuccess(null);
    setLoadingJoin(true);
    try {
      await submitJoinRequestByCode(supabase, {
        inviteCode,
        userId,
        message: joinMessage,
      });
      setInviteCode('');
      setJoinMessage('');
      setSuccess(
        lang === 'bn'
          ? 'গ্রুপে যোগদানের প্রক্রিয়া সম্পন্ন বা অনুরোধ পাঠানো হয়েছে।'
          : 'Group join submitted successfully.'
      );
      await Promise.resolve(onGroupReady());
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to send join request.'));
    } finally {
      setLoadingJoin(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto py-8 px-4 sm:px-6 space-y-8">
      <div className="bg-[#0A192F] text-white rounded-2xl p-6 sm:p-8">
        <p className="text-xs font-medium text-blue-300 mb-2">
          {t.currencyLabel} · {t.timezoneLabel}
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold">{t.group.noGroupsTitle}</h1>
        <p className="text-sm sm:text-base text-slate-300 mt-2 max-w-2xl leading-relaxed">
          {t.group.noGroupsDesc}
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-start gap-2.5 text-sm text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        {/* Create Group Card */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white flex items-center justify-center shrink-0">
              <PlusCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">{t.group.createGroup}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.group.foundingAdminDesc}</p>
            </div>
          </div>

          <form onSubmit={handleCreateGroup} className="space-y-4">
            <div>
              <label htmlFor="new-group-name" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.group.groupName}
              </label>
              <input
                id="new-group-name"
                type="text"
                required
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Dhaka Tech Investors"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="new-group-desc" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.group.groupDesc}
              </label>
              <textarea
                id="new-group-desc"
                rows={3}
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                placeholder="Shared savings, monthly deposits, and joint venture capital"
                className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <button
              type="submit"
              disabled={loadingCreate}
              className="w-full h-11 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors"
            >
              {loadingCreate ? t.common.loading : t.group.createSubmit}
            </button>
          </form>
        </section>

        {/* Join Group Card */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-[#1D4ED8] text-white flex items-center justify-center shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">{t.group.joinGroup}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.group.approvalRequiredDesc}</p>
            </div>
          </div>

          <form onSubmit={handleJoinGroup} className="space-y-4">
            <div>
              <label htmlFor="join-invite-code" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.group.inviteCode} / Group ID
              </label>
              <input
                id="join-invite-code"
                type="text"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="Group ID (UUID) or FM-XXXXXX"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="join-note" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.group.joinMessage}
              </label>
              <textarea
                id="join-note"
                rows={3}
                value={joinMessage}
                onChange={(e) => setJoinMessage(e.target.value)}
                placeholder="Hi, I would like to join this group."
                className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <button
              type="submit"
              disabled={loadingJoin}
              className="w-full h-11 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-medium transition-colors"
            >
              {loadingJoin ? t.common.loading : t.group.submitJoin}
            </button>
          </form>
        </section>
      </div>

      {myRequests.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white mb-4">{t.group.pendingRequests}</h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {myRequests.map((req) => (
              <div key={req.id} className="py-3 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {req.group?.name || 'Group'}{' '}
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      ({req.group?.invite_code || req.group_id.slice(0, 8)})
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {formatDhakaDate(req.created_at, lang)}
                    {req.message ? ` · "${req.message}"` : ''}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 capitalize">
                  <Clock className="w-3.5 h-3.5" />
                  <span>{req.status}</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
