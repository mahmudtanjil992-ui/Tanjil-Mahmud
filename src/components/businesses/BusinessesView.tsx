import React, { useMemo, useState } from 'react';
import { AlertCircle, Briefcase, Check, CheckCircle2, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type { Account, Business, BusinessTransaction, TransactionStatus } from '../../types/fundmate';
import { formatBDT, formatDhakaDate, getTodayDhakaISO } from '../../utils/formatters';
import { calculateBusinessMetrics } from '../../utils/financialCalculations';
import {
  approveBusinessTransactionRpc,
  createBusiness,
  deleteBusiness,
  rejectBusinessTransaction,
  submitBusinessTransaction,
  updateBusiness,
} from '../../services/fundmateApi';
import { Modal } from '../common/Modal';
import { TransactionStatusText } from '../common/StatusText';
import { formatSupabaseError } from '../../utils/supabaseError';

interface BusinessesViewProps {
  supabase: SupabaseClient;
  groupId: string;
  userId: string;
  canApprove: boolean;
  accounts: Account[];
  businesses: Business[];
  businessTransactions: BusinessTransaction[];
  onRefresh: () => Promise<void> | void;
}

export function BusinessesView({
  supabase,
  groupId,
  userId,
  canApprove,
  accounts,
  businesses,
  businessTransactions,
  onRefresh,
}: BusinessesViewProps) {
  const { lang, t } = useLanguage();
  const [bizModal, setBizModal] = useState(false);
  const [editingBiz, setEditingBiz] = useState<Business | null>(null);
  const [txModal, setTxModal] = useState(false);
  const [selectedBizId, setSelectedBizId] = useState('');
  const [filterBizId, setFilterBizId] = useState('all');
  const [filterStatus, setFilterStatus] = useState<'all' | TransactionStatus>('all');
  const [search, setSearch] = useState('');

  // Business creation/edit state
  const [bizName, setBizName] = useState('');
  const [bizCategory, setBizCategory] = useState('');
  const [bizCapital, setBizCapital] = useState('');
  const [bizDesc, setBizDesc] = useState('');
  const [bizStatus, setBizStatus] = useState<'active' | 'paused' | 'closed'>('active');

  // Business tx state
  const [txType, setTxType] = useState<'income' | 'expense'>('income');
  const [txAccountId, setTxAccountId] = useState('');
  const [txCategory, setTxCategory] = useState('Sales Revenue');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(getTodayDhakaISO());
  const [txDesc, setTxDesc] = useState('');

  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businessTransactions.filter((entry) => {
      if (filterBizId !== 'all' && entry.business_id !== filterBizId) return false;
      if (filterStatus !== 'all' && entry.status !== filterStatus) return false;
      if (!q) return true;
      const bizNameMatch = (businesses.find((b) => b.id === entry.business_id)?.name || '').toLowerCase();
      return (
        (entry.description || '').toLowerCase().includes(q) ||
        (entry.category || '').toLowerCase().includes(q) ||
        bizNameMatch.includes(q)
      );
    });
  }, [businessTransactions, businesses, filterBizId, filterStatus, search]);

  const openCreateBiz = () => {
    setEditingBiz(null);
    setBizName('');
    setBizCategory('');
    setBizCapital('');
    setBizDesc('');
    setBizStatus('active');
    setModalError(null);
    setBizModal(true);
  };

  const openEditBiz = (biz: Business) => {
    setEditingBiz(biz);
    setBizName(biz.name);
    setBizCategory(biz.category || '');
    setBizCapital(String(biz.capital_allocated ?? 0));
    setBizDesc(biz.description || '');
    setBizStatus(biz.status || 'active');
    setModalError(null);
    setBizModal(true);
  };

  const handleSaveBiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setModalError(null);
    setSuccess(null);

    const cleanName = bizName.trim();
    if (!cleanName) {
      setModalError(lang === 'bn' ? 'ব্যবসার নাম লিখুন।' : 'Please enter a business name.');
      return;
    }

    let parsedCapital = 0;
    if (bizCapital.trim() !== '') {
      parsedCapital = Number(bizCapital);
      if (!Number.isFinite(parsedCapital) || parsedCapital < 0) {
        setModalError(
          lang === 'bn'
            ? 'মূলধনের পরিমাণ ০ বা তার বেশি সঠিক সংখ্যা হতে হবে।'
            : 'Allocated capital must be zero or a valid positive number.'
        );
        return;
      }
    }

    setSaving(true);
    try {
      if (editingBiz) {
        await updateBusiness(supabase, editingBiz.id, {
          name: cleanName,
          category: bizCategory || null,
          description: bizDesc || null,
          capitalAllocated: parsedCapital,
          status: bizStatus,
        });
        setSuccess(lang === 'bn' ? 'ব্যবসার তথ্য হালনাগাদ হয়েছে।' : 'Business updated successfully.');
      } else {
        await createBusiness(supabase, {
          groupId,
          name: cleanName,
          category: bizCategory,
          description: bizDesc,
          capitalAllocated: parsedCapital,
          userId,
        });
        setSuccess(lang === 'bn' ? 'নতুন ব্যবসা যুক্ত হয়েছে।' : 'Business registered successfully.');
      }
      setBizModal(false);
      await Promise.resolve(onRefresh());
    } catch (err) {
      setModalError(formatSupabaseError(err, lang, 'Unable to save business.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBiz = async (bizId: string) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(bizId);
    try {
      await deleteBusiness(supabase, bizId);
      setConfirmDeleteId(null);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'ব্যবসাটি মুছে ফেলা হয়েছে।' : 'Business deleted.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to delete business.'));
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  const openTxForBusiness = (bizId: string) => {
    setSelectedBizId(bizId);
    setTxAccountId(accounts[0]?.id || '');
    setTxDate(getTodayDhakaISO());
    setTxAmount('');
    setTxDesc('');
    setModalError(null);
    setTxModal(true);
  };

  const handleSubmitBizTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setModalError(null);
    setSuccess(null);
    const cleanCategory = txCategory.trim();
    if (!cleanCategory) {
      setModalError(lang === 'bn' ? 'লেনদেনের ক্যাটাগরি লিখুন।' : 'Please enter a transaction category.');
      return;
    }
    const amt = parseFloat(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setModalError(lang === 'bn' ? 'শূন্যের বেশি সঠিক পরিমাণ দিন।' : 'Enter a valid amount greater than zero.');
      return;
    }

    setSaving(true);
    try {
      await submitBusinessTransaction(supabase, {
        groupId,
        businessId: selectedBizId,
        accountId: txAccountId || null,
        type: txType,
        category: cleanCategory,
        amount: amt,
        description: txDesc,
        transactionDate: txDate,
        userId,
      });
      setTxModal(false);
      await Promise.resolve(onRefresh());
      setSuccess(
        lang === 'bn'
          ? 'ব্যবসায়িক এন্ট্রি অনুমোদনের জন্য জমা দেওয়া হয়েছে।'
          : 'Business transaction submitted for approval.'
      );
    } catch (err) {
      setModalError(formatSupabaseError(err, lang, 'Unable to record business entry.'));
    } finally {
      setSaving(false);
    }
  };

  const handleApproveBizTx = async (id: string) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(id);
    try {
      await approveBusinessTransactionRpc(supabase, id);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'ব্যবসায়িক এন্ট্রি অনুমোদিত হয়েছে।' : 'Business entry approved.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Approval failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectBizTx = async (id: string) => {
    if (busyId) return;
    setError(null);
    setSuccess(null);
    setBusyId(id);
    try {
      await rejectBusinessTransaction(supabase, id);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'ব্যবসায়িক এন্ট্রি বাতিল করা হয়েছে।' : 'Business entry rejected.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Rejection failed.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{t.businesses.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.businesses.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={openCreateBiz}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-600 text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap self-start"
        >
          <Plus className="w-4 h-4" />
          <span>{t.businesses.addBusiness}</span>
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2.5 text-sm text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {businesses.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.businesses.noBusinesses}</p>
          <button
            type="button"
            onClick={openCreateBiz}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>{t.businesses.addBusiness}</span>
          </button>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-6">
          {businesses.map((biz) => {
            const bizEntries = businessTransactions.filter((entry) => entry.business_id === biz.id);
            const metrics = calculateBusinessMetrics(bizEntries);

            return (
              <article
                key={biz.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#0A192F] dark:bg-slate-800 text-white dark:text-blue-300 flex items-center justify-center shrink-0">
                      <Briefcase className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">{biz.name}</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {biz.category || t.businesses.venture} · {t.common[biz.status] || biz.status} · {t.businesses.capital}:{' '}
                        <span className="font-mono-nums">{formatBDT(biz.capital_allocated, lang, false)}</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                    <button
                      type="button"
                      onClick={() => openEditBiz(biz)}
                      aria-label={`${t.common.edit} ${biz.name}`}
                      className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {canApprove &&
                      (confirmDeleteId === biz.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === biz.id}
                            onClick={() => handleDeleteBiz(biz.id)}
                            className="min-h-[40px] px-2.5 rounded-xl bg-red-600 text-white text-xs font-medium"
                          >
                            {t.common.delete}?
                          </button>
                          <button
                            type="button"
                            disabled={busyId === biz.id}
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            {t.common.cancel}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(biz.id)}
                          aria-label={`${t.common.delete} ${biz.name}`}
                          className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-red-200 dark:hover:border-red-900 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    <button
                      type="button"
                      onClick={() => openTxForBusiness(biz.id)}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap"
                    >
                      {t.businesses.recordBizTx}
                    </button>
                  </div>
                </div>

                {biz.description && <p className="text-sm text-slate-600 dark:text-slate-300">{biz.description}</p>}

                <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t.businesses.revenue}</p>
                    <p className="font-mono-nums text-sm font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {formatBDT(metrics.approvedIncome, lang, false)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t.businesses.expenses}</p>
                    <p className="font-mono-nums text-sm font-bold text-red-700 dark:text-rose-400 mt-0.5">
                      {formatBDT(metrics.approvedExpense, lang, false)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t.businesses.netProfit}</p>
                    <p
                      className={`font-mono-nums text-sm font-bold mt-0.5 ${
                        metrics.netProfit >= 0
                          ? 'text-[#0A192F] dark:text-blue-300'
                          : 'text-red-700 dark:text-rose-400'
                      }`}
                    >
                      {formatBDT(metrics.netProfit, lang, false)}
                    </p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Business Transactions Ledger */}
      {businessTransactions.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {t.businesses.recordBizTx}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by business"
                value={filterBizId}
                onChange={(e) => setFilterBizId(e.target.value)}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="all">{t.transactions.filterAll}</option>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                aria-label={t.common.status}
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as 'all' | TransactionStatus)}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="all">{t.transactions.filterAll}</option>
                <option value="pending">{t.transactions.status.pending}</option>
                <option value="approved">{t.transactions.status.approved}</option>
                <option value="rejected">{t.transactions.status.rejected}</option>
              </select>

              <div className="relative w-full sm:w-52">
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.transactions.searchPlaceholder}
                  className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              </div>
            </div>
          </div>
          {filteredEntries.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4 text-center">
              {t.transactions.noTransactions}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredEntries.slice(0, 25).map((entry) => {
                const bizName = businesses.find((b) => b.id === entry.business_id)?.name || t.nav.businesses;
                return (
                  <div key={entry.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {entry.description || entry.category} ·{' '}
                        <span className="font-normal text-slate-600 dark:text-slate-400">{bizName}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        <span>{formatDhakaDate(entry.transaction_date, lang)}</span>
                        <span aria-hidden="true">·</span>
                        <TransactionStatusText status={entry.status} />
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span
                        className={`font-mono-nums text-sm font-bold ${
                          entry.type === 'income'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-rose-400'
                        }`}
                      >
                        {entry.type === 'income' ? '+' : '-'}
                        {formatBDT(entry.amount, lang)}
                      </span>

                      {canApprove && entry.status === 'pending' && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === entry.id}
                            onClick={() => handleApproveBizTx(entry.id)}
                            className="min-h-[36px] px-3 py-1 rounded-lg bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{t.transactions.approve}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === entry.id}
                            onClick={() => handleRejectBizTx(entry.id)}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>{t.transactions.reject}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Create / Edit Business Modal */}
      <Modal
        open={bizModal}
        onClose={() => setBizModal(false)}
        title={editingBiz ? `${t.common.edit}: ${editingBiz.name}` : t.businesses.addBusiness}
      >
        <form onSubmit={handleSaveBiz} className="space-y-4">
          <div>
            <label htmlFor="biz-name" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.businesses.name}
            </label>
            <input
              id="biz-name"
              type="text"
              required
              value={bizName}
              onChange={(e) => setBizName(e.target.value)}
              placeholder="Dhaka Agro Supply"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="biz-cat" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.businesses.category}
              </label>
              <input
                id="biz-cat"
                type="text"
                value={bizCategory}
                onChange={(e) => setBizCategory(e.target.value)}
                placeholder="Retail / E-Commerce / Agro"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="biz-cap" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.businesses.capital}
              </label>
              <input
                id="biz-cap"
                type="number"
                min="0"
                step="0.01"
                value={bizCapital}
                onChange={(e) => setBizCapital(e.target.value)}
                placeholder="250000"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
          </div>

          {editingBiz && (
            <div>
              <label htmlFor="biz-status" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.common.status}
              </label>
              <select
                id="biz-status"
                value={bizStatus}
                onChange={(e) => setBizStatus(e.target.value as 'active' | 'paused' | 'closed')}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="active">{t.common.active}</option>
                <option value="paused">{t.common.paused}</option>
                <option value="closed">{t.common.closed}</option>
              </select>
            </div>
          )}

          <div>
            <label htmlFor="biz-desc" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.description}
            </label>
            <textarea
              id="biz-desc"
              rows={2}
              value={bizDesc}
              onChange={(e) => setBizDesc(e.target.value)}
              className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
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
              onClick={() => setBizModal(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-sm font-medium"
            >
              {saving ? t.common.loading : editingBiz ? t.common.update : t.common.save}
            </button>
          </div>
        </form>
      </Modal>

      {/* Business Income / Expense Modal */}
      <Modal open={txModal} onClose={() => setTxModal(false)} title={t.businesses.recordBizTx}>
        <form onSubmit={handleSubmitBizTx} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(['income', 'expense'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setTxType(kind)}
                className={`min-h-[44px] rounded-xl border text-sm font-medium ${
                  txType === kind
                    ? 'bg-[#0A192F] dark:bg-[#1D4ED8] text-white border-[#0A192F] dark:border-[#1D4ED8]'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
              >
                {kind === 'income' ? t.transactions.types.income : t.transactions.types.expense}
              </button>
            ))}
          </div>

          {accounts.length > 0 && (
            <div>
              <label htmlFor="btx-acc" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.transactions.account}
              </label>
              <select
                id="btx-acc"
                value={txAccountId}
                onChange={(e) => setTxAccountId(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="btx-amount" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.transactions.amount}
              </label>
              <input
                id="btx-amount"
                type="number"
                step="0.01"
                min="1"
                required
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="btx-date" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.transactions.date}
              </label>
              <input
                id="btx-date"
                type="date"
                required
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="btx-cat" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.category}
            </label>
            <input
              id="btx-cat"
              type="text"
              required
              value={txCategory}
              onChange={(e) => setTxCategory(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="btx-desc" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.description}
            </label>
            <textarea
              id="btx-desc"
              rows={2}
              value={txDesc}
              onChange={(e) => setTxDesc(e.target.value)}
              className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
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
              onClick={() => setTxModal(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-sm font-medium"
            >
              {saving ? t.common.loading : t.transactions.submitEntry}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
