import React, { useState } from 'react';
import { ShieldCheck, Database, KeyRound, Globe, ChevronDown, ChevronUp, AlertTriangle, CheckCircle2, Moon, Sun } from 'lucide-react';
import { normalizeSupabaseUrl, saveSupabaseConfig } from '../../lib/supabase';
import { useLanguage } from '../../i18n/LanguageContext';
import { useTheme } from '../../i18n/ThemeContext';
import { formatSupabaseError } from '../../utils/supabaseError';

interface SupabaseSetupScreenProps {
  onConfigured: () => void;
}

export function SupabaseSetupScreen({ onConfigured }: SupabaseSetupScreenProps) {
  const { lang, toggleLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showSchema, setShowSchema] = useState(false);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const cleanUrl = normalizeSupabaseUrl(url);
      const result = saveSupabaseConfig(cleanUrl, anonKey);
      if (!result.ok) {
        setError(result.error || 'Invalid configuration.');
        setLoading(false);
        return;
      }

      // Verify connectivity to the Supabase Auth settings endpoint using public apikey
      const resp = await fetch(`${cleanUrl}/auth/v1/settings`, {
        headers: {
          apikey: anonKey.trim(),
        },
      });

      if (!resp.ok) {
        setError(
          resp.status === 401 || resp.status === 403
            ? 'Supabase rejected the API key. Ensure you entered the public Publishable / Anon key.'
            : `Supabase returned HTTP ${resp.status}. Please check your Project URL.`
        );
        setLoading(false);
        return;
      }

      onConfigured();
    } catch (err) {
      setError(formatSupabaseError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex flex-col">
      <header className="w-full bg-[#0A192F] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#1D4ED8] flex items-center justify-center font-display font-bold text-lg tracking-tight">
              F
            </div>
            <span className="font-display font-bold text-lg tracking-tight whitespace-nowrap">{t.appName}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.profile.lightMode : t.profile.darkMode}
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-white/20 text-white/90 hover:bg-white/10 transition-colors flex items-center justify-center"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={toggleLang}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-white/20 text-xs font-medium text-white/90 hover:bg-white/10 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'বাংলা' : 'English'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-10">
          <div className="flex items-start gap-4 mb-6">
            <div className="w-11 h-11 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#1D4ED8] dark:text-blue-400 mb-1">
                {t.currencyLabel} · {t.timezoneLabel}
              </p>
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{t.setup.title}</h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">{t.setup.subtitle}</p>
            </div>
          </div>

          <div className="mb-6 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-[#0A192F] dark:text-blue-400 shrink-0 mt-0.5" />
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{t.setup.securityNote}</p>
          </div>

          <form onSubmit={handleConnect} className="space-y-5">
            <div>
              <label htmlFor="supabase-url" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.setup.urlLabel}
              </label>
              <input
                id="supabase-url"
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={t.setup.urlPlaceholder}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="supabase-anon" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.setup.anonKeyLabel}
              </label>
              <div className="relative">
                <input
                  id="supabase-anon"
                  type="password"
                  required
                  value={anonKey}
                  onChange={(e) => setAnonKey(e.target.value)}
                  placeholder={t.setup.anonKeyPlaceholder}
                  className="w-full h-11 pl-3.5 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                />
                <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5" />
              </div>
            </div>

            {error && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-700 disabled:opacity-60 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{loading ? t.setup.connecting : t.setup.connectBtn}</span>
            </button>
          </form>

          <p className="text-xs text-slate-500 dark:text-slate-400 mt-4 text-center">{t.setup.envHint}</p>

          <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowSchema((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white py-2"
            >
              <span>{t.setup.schemaToggle}</span>
              {showSchema ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showSchema && (
              <div className="mt-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 space-y-2">
                <p className="font-semibold text-slate-900 dark:text-white">Tables & Views Queried via RLS:</p>
                <p className="font-mono text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  profiles, groups, group_members, group_join_requests, accounts, account_balances, transactions,
                  businesses, business_transactions, savings_goals, savings_contributions, loans, loan_payments,
                  notifications, audit_logs, categories
                </p>
                <p className="font-semibold text-slate-900 dark:text-white pt-1">Database RPC Functions Used:</p>
                <p className="font-mono text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                  create_group, join_group, approve_member_request, reject_member_request, review_transaction,
                  review_business_transaction, contribute_savings_goal, record_loan_payment, is_group_member,
                  is_group_admin
                </p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
