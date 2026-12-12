import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Landmark,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wallet,
} from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type { Account, AccountType, TransactionType } from '../../types/fundmate';
import { formatBDT, maskAccountNumber } from '../../utils/formatters';
import { roundCurrency } from '../../utils/financialCalculations';
import { createAccount, deleteAccount, updateAccount } from '../../services/fundmateApi';
import { Modal } from '../common/Modal';
import { formatSupabaseError } from '../../utils/supabaseError';

interface AccountsViewProps {
  supabase: SupabaseClient;
  groupId: string;
  userId: string;
  accounts: Account[];
  canManage: boolean;
  onQuickTransaction: (type: TransactionType) => void;
  onAccountSaved?: (account: Account) => void;
  onRefresh: () => Promise<void> | void;
}

const ACCOUNT_TYPES: AccountType[] = ['cash', 'bank', 'bkash', 'nagad', 'rocket'];

function channelIcon(type: AccountType) {
  if (type === 'bank') return Landmark;
  if (type === 'cash') return Wallet;
  return Smartphone;
}

export function AccountsView({
  supabase,
  groupId,
  userId,
  accounts,
  canManage,
  onQuickTransaction,
  onAccountSaved,
  onRefresh,
}: AccountsViewProps) {
  const { lang, t } = useLanguage();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('bkash');
  const [maskedNumber, setMaskedNumber] = useState('');
  const [institution, setInstitution] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | AccountType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [saving, setSaving] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const totalBalance = roundCurrency(
    accounts.reduce((sum, acc) => sum + Number(acc.balance || 0), 0)
  );

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      const isActive = acc.is_active !== false;
      if (typeFilter !== 'all' && acc.account_type !== typeFilter) return false;
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;
      if (!q) return true;
      return (
        acc.name.toLowerCase().includes(q) ||
        (acc.institution_name || '').toLowerCase().includes(q) ||
        (acc.holder_name || '').toLowerCase().includes(q) ||
        (acc.account_number_masked || '').toLowerCase().includes(q)
      );
    });
  }, [accounts, search, typeFilter, statusFilter]);

  const openCreateModal = () => {
    setEditingAccount(null);
    setName('');
    setAccountType('bkash');
    setMaskedNumber('');
    setInstitution('');
    setOpeningBalance('0');
    setError(null);
    setModalOpen(true);
  };

  const openEditModal = (acc: Account) => {
    setEditingAccount(acc);
    setName(acc.name);
    setAccountType(acc.account_type);
    setMaskedNumber(acc.account_number || acc.account_number_masked || '');
    setInstitution(acc.holder_name || acc.institution_name || '');
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSuccess(null);

    const cleanName = name.trim();
    if (!cleanName) {
      setError(lang === 'bn' ? 'অ্যাকাউন্টের নাম লিখুন।' : 'Please enter an account label.');
      return;
    }

    if (!editingAccount) {
      if (!groupId || !userId) {
        setError(
          lang === 'bn'
            ? 'সক্রিয় গ্রুপ বা ব্যবহারকারীর তথ্য পাওয়া যায়নি। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।'
            : 'Active group or user session is missing. Please refresh and try again.'
        );
        return;
      }
      const parsedBalance = openingBalance.trim() === '' ? 0 : Number(openingBalance);
      if (!Number.isFinite(parsedBalance) || parsedBalance < 0) {
        setError(
          lang === 'bn'
            ? 'প্রারম্ভিক ব্যালেন্স ০ বা তার বেশি হতে হবে।'
            : 'Initial balance must be zero or a positive number.'
        );
        return;
      }
    }

    setSaving(true);
    try {
      let saved: Account;
      if (editingAccount) {
        saved = await updateAccount(supabase, editingAccount.id, {
          name: cleanName,
          accountNumberMasked: maskedNumber.trim() ? maskAccountNumber(maskedNumber) : null,
          institutionName: institution.trim() || null,
        });
        setSuccess(lang === 'bn' ? 'অ্যাকাউন্ট হালনাগাদ হয়েছে।' : 'Account updated successfully.');
      } else {
        const parsedBalance = openingBalance.trim() === '' ? 0 : Number(openingBalance);
        saved = await createAccount(supabase, {
          groupId,
          name: cleanName,
          accountType,
          accountNumberMasked: maskedNumber.trim() ? maskAccountNumber(maskedNumber) : undefined,
          institutionName: institution.trim() || undefined,
          initialBalance: parsedBalance,
          userId,
        });
        setSuccess(lang === 'bn' ? 'নতুন অ্যাকাউন্ট তৈরি হয়েছে।' : 'Account created successfully.');
      }

      onAccountSaved?.(saved);
      setModalOpen(false);
      await Promise.resolve(onRefresh());
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to save account.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async (accountId: string) => {
    if (busyDeleteId) return;
    setPageError(null);
    setSuccess(null);
    setBusyDeleteId(accountId);
    try {
      await deleteAccount(supabase, accountId);
      setConfirmDeleteId(null);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'অ্যাকাউন্ট মুছে ফেলা হয়েছে।' : 'Account deleted.');
    } catch (err) {
      setPageError(formatSupabaseError(err, lang, 'Unable to delete account.'));
      setConfirmDeleteId(null);
    } finally {
      setBusyDeleteId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{t.accounts.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.accounts.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start">
          {accounts.length >= 2 && (
            <button
              type="button"
              onClick={() => onQuickTransaction('transfer')}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm font-medium whitespace-nowrap"
            >
              {t.dashboard.quickTransfer}
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-600 text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{t.accounts.addAccount}</span>
            </button>
          )}
        </div>
      </div>

      {/* Security reminder & total */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300">
          <ShieldCheck className="w-4 h-4 text-[#0A192F] dark:text-blue-400 shrink-0" />
          <span>{t.accounts.initialNote}</span>
        </div>
        <div className="text-right">
          <span className="text-xs text-slate-500 dark:text-slate-400 mr-2">{t.dashboard.totalApprovedBalance}:</span>
          <span className="font-mono-nums text-base font-bold text-slate-900 dark:text-slate-100">
            {formatBDT(totalBalance, lang)}
          </span>
        </div>
      </div>

      {accounts.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.accounts.accountType}
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | AccountType)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            >
              <option value="all">{t.transactions.filterAll}</option>
              {ACCOUNT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t.accounts.types[type]}
                </option>
              ))}
            </select>

            <select
              aria-label={t.common.status}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            >
              <option value="all">{t.transactions.filterAll}</option>
              <option value="active">{t.common.active}</option>
              <option value="inactive">{t.common.inactive}</option>
            </select>
          </div>

          <div className="relative w-full sm:w-64">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'অ্যাকাউন্ট খুঁজুন...' : 'Search accounts...'}
              className="w-full h-10 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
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

      {accounts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.accounts.noAccounts}</p>
          {canManage && (
            <button
              type="button"
              onClick={openCreateModal}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>{t.accounts.addAccount}</span>
            </button>
          )}
        </div>
      ) : filteredAccounts.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {lang === 'bn' ? 'ফিল্টারের সাথে কোনো অ্যাকাউন্ট মেলেনি।' : 'No accounts match the selected filters.'}
          </p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredAccounts.map((acc) => {
            const Icon = channelIcon(acc.account_type);
            const active = acc.is_active !== false;
            return (
              <article
                key={acc.id}
                className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between ${
                  active ? '' : 'opacity-75'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#0A192F] dark:bg-slate-800 text-white dark:text-blue-300 flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {t.accounts.types[acc.account_type] || acc.account_type}
                        {!active ? ` · ${t.common.inactive}` : ''}
                      </span>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            aria-label={`${t.common.edit} ${acc.name}`}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteId === acc.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyDeleteId === acc.id}
                                onClick={() => handleDeleteAccount(acc.id)}
                                className="px-2 py-1 rounded-lg bg-red-600 text-white text-[11px] font-medium"
                              >
                                {t.common.delete}?
                              </button>
                              <button
                                type="button"
                                disabled={busyDeleteId === acc.id}
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300"
                              >
                                {t.common.cancel}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(acc.id)}
                              aria-label={`${t.common.delete} ${acc.name}`}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-900"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 mt-4">{acc.name}</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {[acc.institution_name, acc.account_number_masked].filter(Boolean).join(' · ') ||
                      (active ? t.common.active : t.common.inactive)}
                  </p>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t.common.amount}</p>
                    <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {formatBDT(acc.balance, lang)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onQuickTransaction('deposit')}
                    disabled={!active}
                    className="text-xs font-medium text-[#1D4ED8] dark:text-blue-400 hover:underline disabled:opacity-40 whitespace-nowrap"
                  >
                    {t.dashboard.quickDeposit}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingAccount ? `${t.common.edit}: ${editingAccount.name}` : t.accounts.addAccount}
        subtitle={t.accounts.initialNote}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!editingAccount && (
            <div>
              <label className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.accounts.accountType}
              </label>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {ACCOUNT_TYPES.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setAccountType(type)}
                    className={`min-h-[44px] px-2 py-2 rounded-xl border text-xs font-medium transition-colors ${
                      accountType === type
                        ? 'bg-[#0A192F] dark:bg-[#1D4ED8] text-white border-[#0A192F] dark:border-[#1D4ED8]'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {t.accounts.types[type]}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="acc-name" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.accounts.accountName}
            </label>
            <input
              id="acc-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Group bKash Merchant / Main Cash Box"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="acc-masked" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.accounts.maskedNumber}
              </label>
              <input
                id="acc-masked"
                type="text"
                maxLength={20}
                value={maskedNumber}
                onChange={(e) => setMaskedNumber(e.target.value)}
                placeholder="e.g. 8842 (last 4 only)"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="acc-inst" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.accounts.institution}
              </label>
              <input
                id="acc-inst"
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="BRAC Bank / Dutch-Bangla"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
          </div>

          {!editingAccount && (
            <div>
              <label htmlFor="acc-opening" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.accounts.openingBalance}
              </label>
              <input
                id="acc-opening"
                type="number"
                step="0.01"
                min="0"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-600 disabled:opacity-60 text-white text-sm font-medium"
            >
              {saving ? t.common.loading : editingAccount ? t.common.update : t.common.save}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

