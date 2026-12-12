import React, { useMemo, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy, Pencil, Search, UserCheck, Users, X } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type { Group, GroupJoinRequest, GroupMember, MemberRole } from '../../types/fundmate';
import { formatDhakaDate } from '../../utils/formatters';
import {
  approveMemberRequest,
  rejectMemberRequest,
  updateGroupDetails,
  updateMemberRole,
  updateMemberStatus,
} from '../../services/fundmateApi';
import { Modal } from '../common/Modal';
import { formatSupabaseError } from '../../utils/supabaseError';
import { resolveEffectiveMemberRole } from '../../utils/groupRoles';

interface MembersViewProps {
  supabase: SupabaseClient;
  group: Group;
  currentUserId: string;
  isAdmin: boolean;
  members: GroupMember[];
  joinRequests: GroupJoinRequest[];
  joinRequestsTableMissing?: boolean;
  onRefresh: () => Promise<void> | void;
  onGroupUpdated: () => Promise<void> | void;
}

export function MembersView({
  supabase,
  group,
  currentUserId,
  isAdmin,
  members,
  joinRequests,
  joinRequestsTableMissing = false,
  onRefresh,
  onGroupUpdated,
}: MembersViewProps) {
  const { lang, t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [editGroupOpen, setEditGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState(group.name);
  const [savingGroup, setSavingGroup] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [confirmDeactivateId, setConfirmDeactivateId] = useState<string | null>(null);

  const pendingRequests = joinRequests.filter((r) => r.status === 'pending');
  const shareToken = group.invite_code || group.id;

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((member) => {
      const inactive = member.status === 'inactive';
      if (statusFilter === 'active' && inactive) return false;
      if (statusFilter === 'inactive' && !inactive) return false;
      if (!q) return true;
      const haystack = [
        member.profile?.full_name,
        member.profile?.email,
        member.profile?.phone,
        member.role,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [members, search, statusFilter]);

  const handleCopyInvite = async () => {
    if (!shareToken) return;
    try {
      await navigator.clipboard.writeText(shareToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = shareToken;
        el.setAttribute('readonly', '');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // ignore clipboard restrictions
      }
    }
  };

  const handleApproveRequest = async (reqId: string) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(reqId);
    try {
      await approveMemberRequest(supabase, reqId);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'সদস্যের অনুরোধ অনুমোদিত হয়েছে।' : 'Member request approved.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to approve member request.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectRequest = async (reqId: string) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(reqId);
    try {
      await rejectMemberRequest(supabase, reqId);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'যোগদানের অনুরোধ প্রত্যাখ্যান করা হয়েছে।' : 'Join request declined.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to reject member request.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRoleChange = async (memberId: string, role: MemberRole) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(memberId);
    try {
      await updateMemberRole(supabase, memberId, role);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'সদস্যের পদবি হালনাগাদ হয়েছে।' : 'Member role updated.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to update role.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleMemberStatus = async (member: GroupMember) => {
    if (busyId) return;
    const isCurrentlyInactive = member.status === 'inactive';
    if (!isCurrentlyInactive && confirmDeactivateId !== member.id) {
      setConfirmDeactivateId(member.id);
      return;
    }
    setError(null);
    setSuccess(null);
    setBusyId(member.id);
    setConfirmDeactivateId(null);
    const nextStatus = isCurrentlyInactive ? 'active' : 'inactive';
    try {
      await updateMemberStatus(supabase, member.id, nextStatus);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'সদস্যের অবস্থা হালনাগাদ হয়েছে।' : 'Member status updated.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to update member status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingGroup) return;
    setModalError(null);
    setError(null);
    setSuccess(null);
    if (!groupName.trim()) {
      setModalError(lang === 'bn' ? 'গ্রুপের নাম লিখুন।' : 'Group name is required.');
      return;
    }
    setSavingGroup(true);
    try {
      await updateGroupDetails(supabase, group.id, {
        name: groupName,
      });
      setEditGroupOpen(false);
      await Promise.resolve(onGroupUpdated());
      setSuccess(lang === 'bn' ? 'গ্রুপের তথ্য হালনাগাদ হয়েছে।' : 'Group details updated.');
    } catch (err) {
      setModalError(formatSupabaseError(err, lang, 'Unable to update group details.'));
    } finally {
      setSavingGroup(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{t.members.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.members.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setGroupName(group.name);
                setModalError(null);
                setEditGroupOpen(true);
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>{t.common.edit}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyInvite}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Copy className="w-4 h-4 text-[#0A192F] dark:text-blue-400" />
            <span className="font-mono text-xs">{group.invite_code || `${group.id.slice(0, 8)}…`}</span>
            <span className="text-xs text-[#1D4ED8] dark:text-blue-400">{copied ? t.group.copied : t.group.copyInvite}</span>
          </button>
        </div>
      </div>

      {/* Group Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">{group.name}</h2>
          {group.description && <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{group.description}</p>}
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {group.currency} · {group.timezone}
        </span>
      </div>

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

      {/* Pending Join Requests (Admin) */}
      {isAdmin && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <UserCheck className="w-5 h-5 text-[#0A192F] dark:text-blue-400" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {t.members.pendingRequests} ({pendingRequests.length})
            </h2>
          </div>

          {pendingRequests.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {joinRequestsTableMissing
                ? lang === 'bn'
                  ? 'এই ডাটাবেজে group_join_requests টেবিল নেই; নতুন সদস্যরা Group ID ব্যবহার করে join_group RPC দিয়ে সরাসরি যোগ দিতে পারবেন।'
                  : 'Pending join requests table (group_join_requests) is not provisioned in this database. Members can join directly using the Group ID above via public.join_group.'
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
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {req.profile?.email || ''} · {formatDhakaDate(req.created_at, lang)}
                    </p>
                    {req.message && <p className="text-xs text-slate-700 dark:text-slate-300 mt-1.5">"{req.message}"</p>}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleApproveRequest(req.id)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-[#1e40af] disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{busyId === req.id ? t.common.loading : t.members.approveMember}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleRejectRequest(req.id)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-60 text-slate-700 dark:text-slate-300 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{busyId === req.id ? t.common.loading : t.members.rejectMember}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Active Members Directory */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-[#0A192F] dark:text-blue-400" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {t.nav.members} ({filteredMembers.length}/{members.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.common.search}
                aria-label={t.common.search}
                className="h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              {(['all', 'active', 'inactive'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => setStatusFilter(statusKey)}
                  className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-lg transition-colors ${
                    statusFilter === statusKey
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {statusKey === 'all'
                    ? t.transactions.filterAll
                    : statusKey === 'active'
                      ? t.common.active
                      : t.common.inactive}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {filteredMembers.map((member) => {
            const displayName = member.profile?.full_name || member.profile?.email || 'Member';
            const isSelf = member.user_id === currentUserId;
            const isGroupOwner = group.created_by === member.user_id || member.role === 'owner';
            const effectiveRole: MemberRole = resolveEffectiveMemberRole(
              group.created_by,
              member.user_id,
              member.role
            );
            const inactive = member.status === 'inactive';
            const confirmingDeactivate = confirmDeactivateId === member.id;
            return (
              <div key={member.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#0A192F] dark:bg-[#1D4ED8] text-white font-display font-bold text-sm flex items-center justify-center shrink-0">
                    {displayName.slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {displayName}
                      {isSelf ? ' (You)' : ''}
                      {inactive ? ` · ${t.common.inactive}` : ''}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {[member.profile?.email, member.profile?.phone].filter(Boolean).join(' · ')}
                      {[member.profile?.email, member.profile?.phone].filter(Boolean).length > 0 ? ' · ' : ''}
                      {formatDhakaDate(member.joined_at, lang)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {isAdmin && !isSelf && !isGroupOwner ? (
                    <>
                      <select
                        aria-label={`Role for ${displayName}`}
                        disabled={busyId === member.id}
                        value={effectiveRole}
                        onChange={(e) => handleRoleChange(member.id, e.target.value as MemberRole)}
                        className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      >
                        <option value="admin">{t.members.roles.admin}</option>
                        <option value="treasurer">{t.members.roles.treasurer}</option>
                        <option value="member">{t.members.roles.member}</option>
                      </select>
                      {confirmingDeactivate ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === member.id}
                            onClick={() => handleToggleMemberStatus(member)}
                            className="h-10 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
                          >
                            {t.common.confirm}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === member.id}
                            onClick={() => setConfirmDeactivateId(null)}
                            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            {t.common.cancel}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === member.id}
                          onClick={() => handleToggleMemberStatus(member)}
                          className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          {inactive ? t.common.active : t.common.inactive}
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs font-semibold text-[#0A192F] dark:text-blue-400">
                      {t.members.roles[effectiveRole] || effectiveRole}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
          {filteredMembers.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              {lang === 'bn' ? 'ফিল্টার অনুযায়ী কোনো সদস্য পাওয়া যায়নি।' : 'No members match the selected filter.'}
            </p>
          )}
        </div>
      </section>

      <Modal open={editGroupOpen} onClose={() => setEditGroupOpen(false)} title={t.common.edit}>
        <form onSubmit={handleSaveGroup} className="space-y-4">
          <div>
            <label htmlFor="edit-grp-name" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.group.groupName}
            </label>
            <input
              id="edit-grp-name"
              type="text"
              required
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          {modalError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{modalError}</span>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setEditGroupOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={savingGroup}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-sm font-medium"
            >
              {savingGroup ? t.common.loading : t.common.update}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
