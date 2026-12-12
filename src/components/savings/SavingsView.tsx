import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Pencil, PiggyBank, Plus, Search, Trash2 } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type { Account, GroupMember, SavingsContribution, SavingsGoal } from '../../types/fundmate';
import { formatBDT, formatDhakaDate, getTodayDhakaISO } from '../../utils/formatters';
import { calculateSavingsProgress } from '../../utils/financialCalculations';
import {
  contributeToSavingsGoal,
  createSavingsGoal,
  deleteSavingsGoal,
  updateSavingsGoal,
} from '../../services/fundmateApi';
import { createClientRequestId } from '../../utils/ledgerMappers';
import { Modal } from '../common/Modal';
import { formatSupabaseError } from '../../utils/supabaseError';

interface SavingsViewProps {
  supabase: SupabaseClient;
  groupId: string;
  userId: string;
  canManage?: boolean;
  accounts: Account[];
  members?: GroupMember[];
  savingsGoals: SavingsGoal[];
  savingsContributions: SavingsContribution[];
  contributionsTableMissing?: boolean;
  onRefresh: () => Promise<void> | void;
}

export function SavingsView({
  supabase,
  groupId,
  userId,
  canManage = true,
  accounts,
  members = [],
  savingsGoals,
  savingsContributions,
  contributionsTableMissing = false,
  onRefresh,
}: SavingsViewProps) {
  const { lang, t } = useLanguage();
  const [goalModal, setGoalModal] = useState(false);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [contribModal, setContribModal] = useState(false);
  const [activeGoal, setActiveGoal] = useState<SavingsGoal | null>(null);

  const [title, setTitle] = useState('');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [goalStatus, setGoalStatus] = useState<'active' | 'completed' | 'paused'>('active');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed' | 'paused'>('all');

  const [contribAccountId, setContribAccountId] = useState('');
  const [contribAmount, setContribAmount] = useState('');
  const [contribDate, setContribDate] = useState(() => getTodayDhakaISO());
  const [contribNote, setContribNote] = useState('');
  const [contribRequestId, setContribRequestId] = useState('');

  const [saving, setSaving] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const filteredGoals = useMemo(() => {
    const q = search.trim().toLowerCase();
    return savingsGoals.filter((goal) => {
      if (statusFilter !== 'all' && goal.status !== statusFilter) return false;
      if (!q) return true;
      return goal.title.toLowerCase().includes(q);
    });
  }, [savingsGoals, search, statusFilter]);

  const openCreateGoal = () => {
    setEditingGoal(null);
    setTitle('');
    setTargetAmount('');
    setTargetDate('');
    setGoalStatus('active');
    setModalError(null);
    setGoalModal(true);
  };

  const openEditGoal = (goal: SavingsGoal) => {
    setEditingGoal(goal);
    setTitle(goal.title);
    setTargetAmount(String(goal.target_amount));
    setTargetDate(goal.target_date ? goal.target_date.slice(0, 10) : '');
    setGoalStatus(goal.status || 'active');
    setModalError(null);
    setGoalModal(true);
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setModalError(null);
    setSuccess(null);

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setModalError(lang === 'bn' ? 'সঞ্চয় লক্ষ্যের শিরোনাম লিখুন।' : 'Please enter a savings goal title.');
      return;
    }

    const target = parseFloat(targetAmount);
    if (!Number.isFinite(target) || target <= 0) {
      setModalError(lang === 'bn' ? 'সঠিক লক্ষ্যমাত্রা দিন।' : 'Target amount must be greater than zero.');
      return;
    }

    setSaving(true);
    try {
      if (editingGoal) {
        await updateSavingsGoal(supabase, editingGoal.id, {
          title: cleanTitle,
          targetAmount: target,
          targetDate: targetDate || null,
          status: goalStatus,
        });
        setSuccess(lang === 'bn' ? 'সঞ্চয় লক্ষ্য হালনাগাদ হয়েছে।' : 'Savings goal updated successfully.');
      } else {
        await createSavingsGoal(supabase, {
          groupId,
          title: cleanTitle,
          targetAmount: target,
          targetDate: targetDate || undefined,
          userId,
        });
        setSuccess(lang === 'bn' ? 'নতুন সঞ্চয় লক্ষ্য তৈরি হয়েছে।' : 'Savings goal created successfully.');
      }
      setGoalModal(false);
      await Promise.resolve(onRefresh());
    } catch (err) {
      setModalError(formatSupabaseError(err, lang, 'Unable to save savings goal.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGoal = async (goalId: string) => {
    if (busyDeleteId) return;
    setPageError(null);
    setSuccess(null);
    setBusyDeleteId(goalId);
    try {
      await deleteSavingsGoal(supabase, goalId);
      setConfirmDeleteId(null);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'সঞ্চয় লক্ষ্য মুছে ফেলা হয়েছে।' : 'Savings goal deleted.');
    } catch (err) {
      setPageError(formatSupabaseError(err, lang, 'Unable to delete savings goal.'));
      setConfirmDeleteId(null);
    } finally {
      setBusyDeleteId(null);
    }
  };

  const openContribute = (goal: SavingsGoal) => {
    setActiveGoal(goal);
    setContribAccountId(goal.linked_account_id || accounts[0]?.id || '');
    setContribAmount('');
    setContribDate(getTodayDhakaISO());
    setContribNote('');
    setContribRequestId(createClientRequestId());
    setModalError(null);
    setContribModal(true);
  };

  const handleContribute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !activeGoal) return;
    setModalError(null);
    setSuccess(null);
    if (!contribAccountId) {
      setModalError(lang === 'bn' ? 'অনুগ্রহ করে একটি অ্যাকাউন্ট নির্বাচন করুন।' : 'Please select an account first.');
      return;
    }
    const amount = parseFloat(contribAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setModalError(lang === 'bn' ? 'সঠিক জমার পরিমাণ দিন।' : 'Enter a valid contribution amount.');
      return;
    }

    setSaving(true);
    try {
      await contributeToSavingsGoal(supabase, {
        goalId: activeGoal.id,
        groupId,
        accountId: contribAccountId,
        amount,
        userId,
        note: contribNote,
        contributionDate: contribDate || getTodayDhakaISO(),
        clientRequestId: contribRequestId || createClientRequestId(),
      });
      setContribModal(false);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'সঞ্চয় জমা সফলভাবে যুক্ত হয়েছে।' : 'Savings contribution recorded.');
    } catch (err) {
      setModalError(formatSupabaseError(err, lang, 'Unable to record contribution.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{t.savings.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.savings.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={openCreateGoal}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-600 text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap self-start"
        >
          <Plus className="w-4 h-4" />
          <span>{t.savings.addGoal}</span>
        </button>
      </div>

      {savingsGoals.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <select
            aria-label={t.common.status}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'completed' | 'paused')}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="all">{t.transactions.filterAll}</option>
            <option value="active">{t.common.active}</option>
            <option value="paused">{t.common.paused}</option>
            <option value="completed">{t.common.completed}</option>
          </select>

          <div className="relative w-full sm:w-64">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'সঞ্চয় লক্ষ্য খুঁজুন...' : 'Search savings goals...'}
              className="w-full h-10 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          </div>
        </div>
      )}

      {pageError && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{pageError}</span>
        </div>
      )}

      {success && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2.5 text-sm text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {savingsGoals.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.savings.noGoals}</p>
          <button
            type="button"
            onClick={openCreateGoal}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>{t.savings.addGoal}</span>
          </button>
        </div>
      ) : filteredGoals.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {lang === 'bn' ? 'ফিল্টার অনুযায়ী কোনো সঞ্চয় লক্ষ্য মেলেনি।' : 'No savings goals match your filters.'}
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-6">
          {filteredGoals.map((goal) => {
            const { percentage: pct } = calculateSavingsProgress(goal.current_amount, goal.target_amount);
            return (
              <article
                key={goal.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#0A192F] dark:bg-slate-800 text-white dark:text-blue-300 flex items-center justify-center shrink-0">
                      <PiggyBank className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">{goal.title}</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {goal.target_date
                          ? `${t.savings.targetDate}: ${formatDhakaDate(goal.target_date, lang)}`
                          : t.savings.ongoing}
                        {` · ${t.common[goal.status] || goal.status}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                    <button
                      type="button"
                      onClick={() => openEditGoal(goal)}
                      aria-label={`${t.common.edit} ${goal.title}`}
                      className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {canManage &&
                      (confirmDeleteId === goal.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyDeleteId === goal.id}
                            onClick={() => handleDeleteGoal(goal.id)}
                            className="min-h-[40px] px-2.5 rounded-xl bg-red-600 text-white text-xs font-medium"
                          >
                            {t.common.delete}?
                          </button>
                          <button
                            type="button"
                            disabled={busyDeleteId === goal.id}
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            {t.common.cancel}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(goal.id)}
                          aria-label={`${t.common.delete} ${goal.title}`}
                          className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-red-200 dark:hover:border-red-900 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => openContribute(goal)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1D4ED8] hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
                    >
                      {t.savings.contribute}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between text-sm mb-2">
                    <span className="font-mono-nums font-bold text-slate-900 dark:text-slate-100">
                      {formatBDT(goal.current_amount, lang)}
                    </span>
                    <span className="font-mono-nums text-xs text-slate-500 dark:text-slate-400">
                      {pct.toFixed(1)}% · {t.savings.targetAmount}: {formatBDT(goal.target_amount, lang, false)}
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0A192F] dark:bg-[#1D4ED8] rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Savings Contributions History */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 mb-4">{t.common.history}</h2>
        {contributionsTableMissing ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'ডাটাবেজে savings_contributions টেবিল বা contribute_savings_goal RPC এখনো যোগ করা হয়নি।'
              : 'Savings contributions table (savings_contributions) is not provisioned in this database yet. Apply the migration SQL to record and track contributions.'}
          </p>
        ) : savingsContributions.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {lang === 'bn' ? 'এখনো কোনো সঞ্চয় জমা রেকর্ড করা হয়নি।' : 'No savings contributions recorded yet.'}
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {savingsContributions.slice(0, 20).map((c) => {
              const goalTitle = savingsGoals.find((g) => g.id === c.goal_id)?.title || t.nav.savings;
              const accountName = c.account_id ? accounts.find((a) => a.id === c.account_id)?.name : null;
              const contributorId = c.contributor_id || c.created_by;
              const contributorName = members.find((m) => m.user_id === contributorId)?.profile?.full_name;
              const displayDate = formatDhakaDate(c.contribution_date || c.created_at, lang);
              return (
                <div key={c.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{goalTitle}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {[displayDate, contributorName, accountName, c.note].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <span className="font-mono-nums text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    +{formatBDT(c.amount, lang)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Create / Edit Savings Goal Modal */}
      <Modal
        open={goalModal}
        onClose={() => setGoalModal(false)}
        title={editingGoal ? `${t.common.edit}: ${editingGoal.title}` : t.savings.addGoal}
      >
        <form onSubmit={handleSaveGoal} className="space-y-4">
          <div>
            <label htmlFor="goal-title" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.savings.goalTitle}
            </label>
            <input
              id="goal-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Emergency Reserve Fund / Land Down Payment"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="goal-target" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.savings.targetAmount}
              </label>
              <input
                id="goal-target"
                type="number"
                step="0.01"
                min="1"
                required
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="goal-date" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.savings.targetDate}
              </label>
              <input
                id="goal-date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {editingGoal && (
            <div>
              <label htmlFor="goal-status" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.common.status}
              </label>
              <select
                id="goal-status"
                value={goalStatus}
                onChange={(e) => setGoalStatus(e.target.value as 'active' | 'completed' | 'paused')}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="active">{t.common.active}</option>
                <option value="paused">{t.common.paused}</option>
                <option value="completed">{t.common.completed}</option>
              </select>
            </div>
          )}

          {modalError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{modalError}</span>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setGoalModal(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-sm font-medium"
            >
              {saving ? t.common.loading : editingGoal ? t.common.update : t.common.save}
            </button>
          </div>
        </form>
      </Modal>

      {/* Contribute Modal */}
      <Modal
        open={contribModal}
        onClose={() => setContribModal(false)}
        title={t.savings.contribute}
        subtitle={activeGoal?.title}
      >
        <form onSubmit={handleContribute} className="space-y-4">
          <div>
            <label htmlFor="contrib-acc" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.account}
            </label>
            <select
              id="contrib-acc"
              required
              value={contribAccountId}
              onChange={(e) => setContribAccountId(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({formatBDT(acc.balance, lang, false)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="contrib-amt" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.transactions.amount}
              </label>
              <input
                id="contrib-amt"
                type="number"
                step="0.01"
                min="1"
                required
                value={contribAmount}
                onChange={(e) => setContribAmount(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="contrib-date" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.common.date}
              </label>
              <input
                id="contrib-date"
                type="date"
                required
                value={contribDate}
                onChange={(e) => setContribDate(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="contrib-note" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.description}
            </label>
            <input
              id="contrib-note"
              type="text"
              value={contribNote}
              onChange={(e) => setContribNote(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          {modalError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{modalError}</span>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setContribModal(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-sm font-medium"
            >
              {saving ? t.common.loading : t.common.save}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
