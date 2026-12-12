import React, { useState } from 'react';
import {
  Activity,
  Globe,
  Lock,
  Mail,
  User,
  Phone,
  ArrowRight,
  Shield,
  AlertCircle,
  CheckCircle2,
  Moon,
  Settings2,
  Sun,
} from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import { useTheme } from '../../i18n/ThemeContext';
import {
  checkSupabaseAuthEndpoint,
  clearSupabaseConfig,
  getSupabaseConfig,
  type SupabaseAuthDiagnosticResult,
} from '../../lib/supabase';
import { upsertUserProfile } from '../../services/fundmateApi';
import { formatSupabaseError } from '../../utils/supabaseError';

interface AuthScreenProps {
  supabase: SupabaseClient;
  onDisconnected: () => void;
}

export function AuthScreen({ supabase, onDisconnected }: AuthScreenProps) {
  const { lang, toggleLang, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResult, setDiagResult] = useState<SupabaseAuthDiagnosticResult | null>(null);

  const configSource = getSupabaseConfig().source;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      if (mode === 'signin') {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) throw signInErr;
      } else {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
              phone: phone.trim(),
            },
          },
        });
        if (signUpErr) throw signUpErr;

        if (data.user && data.session) {
          try {
            await upsertUserProfile(supabase, {
              id: data.user.id,
              full_name: fullName.trim() || null,
              phone: phone.trim() || null,
            });
          } catch (profileErr) {
            console.warn('Profile sync deferred after signup:', profileErr);
          }
        } else {
          setNotice(t.auth.checkEmail);
        }
      }
    } catch (err) {
      setError(formatSupabaseError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (loading) return;
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError(lang === 'bn' ? 'প্রথমে উপরের ঘরে আপনার ইমেইল দিন।' : 'Enter your email address above first.');
      return;
    }
    setLoading(true);
    try {
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin,
      });
      if (resetErr) throw resetErr;
      setNotice(t.auth.resetSent);
    } catch (err) {
      setError(formatSupabaseError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  const handleRunDiagnostic = async () => {
    setDiagRunning(true);
    try {
      const result = await checkSupabaseAuthEndpoint();
      setDiagResult(result);
    } finally {
      setDiagRunning(false);
    }
  };

  const renderDiagnosticSummary = (res: SupabaseAuthDiagnosticResult) => {
    const isBn = lang === 'bn';
    if (res.category === 'ok') {
      return isBn
        ? `সুপাবেজ Auth সার্ভার সক্রিয় রয়েছে (HTTP ${res.status}, ${res.latencyMs}ms)।`
        : `Supabase Auth endpoint is reachable (HTTP ${res.status}, ${res.latencyMs}ms).`;
    }
    if (res.category === 'offline') {
      return isBn
        ? 'ব্রাউজার অফলাইন অবস্থায় রয়েছে (ইন্টারনেট সংযোগ বিচ্ছিন্ন)।'
        : 'Browser reports offline (no network connection detected).';
    }
    if (res.category === 'http_error') {
      if (res.status === 401 || res.status === 403) {
        return isBn
          ? `Auth সার্ভার সংযুক্ত হয়েছে, তবে পাবলিক API কী প্রত্যাখ্যান করেছে (HTTP ${res.status})।`
          : `Auth server responded, but rejected the configured public apikey (HTTP ${res.status}).`;
      }
      return isBn
        ? `Auth সার্ভার HTTP ${res.status}${res.statusText ? ` (${res.statusText})` : ''} ত্রুটি ফিরিয়েছে।`
        : `Auth server returned HTTP ${res.status}${res.statusText ? ` (${res.statusText})` : ''}.`;
    }
    if (res.category === 'missing_config') {
      return isBn ? 'সুপাবেজ URL বা পাবলিক কী কনফিগার করা নেই।' : 'Supabase URL or public key is missing.';
    }
    return isBn
      ? `ব্রাউজার থেকে Auth সার্ভারে সংযোগ করা যায়নি (${res.errorName || 'NetworkError'}: ${
          res.errorMessage || 'CORS / নেটওয়ার্ক ব্লক'
        })। ${
          res.inIframe
            ? 'অ্যাপটি iframe-এ চালু আছে—ফায়ারফক্স ট্র্যাকিং প্রটেকশন, অ্যাড-ব্লকার, CORS বা বিরতিতে থাকা সুপাবেজ প্রজেক্ট যাচাই করুন।'
            : 'CORS, ফায়ারওয়াল/ভিপিএন, DNS/TLS বা সুপাবেজ প্রজেক্ট সক্রিয় আছে কি না যাচাই করুন।'
        }`
      : `Browser could not reach the Auth endpoint (${res.errorName || 'NetworkError'}: ${
          res.errorMessage || 'Network/CORS blocked'
        }). ${
          res.inIframe
            ? 'Running inside an iframe — check browser Tracking Protection, ad-blockers, CORS preflight, or whether the Supabase project is paused.'
            : 'Check CORS headers, DNS/TLS, VPN/proxy, or whether the Supabase project is paused.'
        }`;
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 grid lg:grid-cols-12">
      {/* Left Architectural Navy Panel */}
      <div className="lg:col-span-5 bg-[#0A192F] text-white p-6 sm:p-10 lg:p-14 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1D4ED8] flex items-center justify-center font-display font-bold text-xl">
              F
            </div>
            <span className="font-display font-bold text-xl tracking-tight">{t.appName}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.profile.lightMode : t.profile.darkMode}
              title={theme === 'dark' ? t.profile.lightMode : t.profile.darkMode}
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-white/20 text-white/90 hover:bg-white/10 transition-colors flex items-center justify-center"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={toggleLang}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-white/20 text-xs font-medium text-white/90 hover:bg-white/10 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'en' ? 'বাংলা' : 'English'}</span>
            </button>
          </div>
        </div>

        <div className="my-10 lg:my-0 space-y-6">
          <p className="text-xs font-medium text-blue-300">
            {t.tagline} · {t.currencyLabel} · {t.timezoneLabel}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold leading-tight text-white">
            {t.auth.welcomeBack}
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-md">
            {t.auth.createProfileSub}
          </p>

          <div className="pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-slate-300">
            <div>
              <p className="font-semibold text-white mb-1">
                {lang === 'bn' ? 'মাল্টি-চ্যানেল ওয়ালেট' : 'Multi-Channel Wallets'}
              </p>
              <p>{lang === 'bn' ? 'ক্যাশ · ব্যাংক · বিকাশ · নগদ · রকেট' : 'Cash · Bank · bKash · Nagad · Rocket'}</p>
            </div>
            <div>
              <p className="font-semibold text-white mb-1">
                {lang === 'bn' ? 'RPC লেজার অনুমোদন' : 'RPC Ledger Approvals'}
              </p>
              <p>
                {lang === 'bn'
                  ? 'অপেক্ষমাণ লেনদেন ব্যালেন্স পরিবর্তন করে না'
                  : 'Pending items never alter balances'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-6 border-t border-white/10 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-blue-300 shrink-0" />
            <span>
              {lang === 'bn'
                ? 'সুপাবেজ Auth ও Row Level Security সুরক্ষিত'
                : 'Supabase Auth & Row Level Security'}
            </span>
          </div>
          {configSource === 'local' && (
            <button
              type="button"
              onClick={() => {
                clearSupabaseConfig();
                onDisconnected();
              }}
              className="text-slate-300 hover:text-white underline inline-flex items-center gap-1"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>{t.setup.resetConfig}</span>
            </button>
          )}
        </div>
      </div>

      {/* Right Authentication Form */}
      <div className="lg:col-span-7 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError(null);
                setNotice(null);
              }}
              className={`flex-1 min-h-[40px] text-sm font-medium rounded-lg transition-colors ${
                mode === 'signin'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.auth.signIn}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
                setNotice(null);
              }}
              className={`flex-1 min-h-[40px] text-sm font-medium rounded-lg transition-colors ${
                mode === 'signup'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.auth.signUp}
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label htmlFor="auth-fullname" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                    {t.auth.fullName}
                  </label>
                  <div className="relative">
                    <input
                      id="auth-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      placeholder="Mahmudul Hasan"
                    />
                    <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  </div>
                </div>

                <div>
                  <label htmlFor="auth-phone" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                    {t.auth.phone}
                  </label>
                  <div className="relative">
                    <input
                      id="auth-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                      placeholder="+880 1XXX-XXXXXX"
                    />
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                  </div>
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.auth.email}
              </label>
              <div className="relative">
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  placeholder="name@example.com"
                />
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="auth-password" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                  {t.auth.password}
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={handleResetPassword}
                    className="text-xs font-medium text-[#1D4ED8] dark:text-blue-400 hover:underline"
                  >
                    {t.auth.forgotPassword}
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  placeholder="••••••••"
                />
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-xs sm:text-sm text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-start gap-2.5 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-700 disabled:opacity-60 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2"
            >
              <span>{loading ? t.common.loading : mode === 'signin' ? t.auth.signInCta : t.auth.signUpCta}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div className="text-center">
              <button
                type="button"
                onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
                className="text-sm font-medium text-[#1D4ED8] dark:text-blue-400 hover:underline"
              >
                {mode === 'signin' ? t.auth.switchToSignUp : t.auth.switchToSignIn}
              </button>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleRunDiagnostic}
                disabled={diagRunning}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-60 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors flex items-center justify-center gap-2"
              >
                <Activity className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" />
                <span>{diagRunning ? t.auth.testingConnection : t.auth.testConnectionBtn}</span>
              </button>

              {diagResult && (
                <div
                  className={`mt-3 p-3 rounded-xl border text-xs space-y-1.5 ${
                    diagResult.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-950 dark:text-amber-200'
                  }`}
                >
                  <p className="font-semibold">{t.auth.diagTitle}</p>
                  <p className="leading-relaxed">{renderDiagnosticSummary(diagResult)}</p>
                  <div className="pt-1 font-mono text-[11px] opacity-85 space-y-0.5 break-all">
                    <div>
                      Endpoint: {diagResult.endpoint || 'N/A'}
                    </div>
                    <div>
                      Status: {diagResult.status || '0 (Network/CORS)'} · Latency: {diagResult.latencyMs}ms · CORS:{' '}
                      {diagResult.corsAllowedOrigin || 'none'}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
