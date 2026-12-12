import type { Language } from '../types/fundmate';
import { getLastFailedSupabaseRequest } from '../lib/supabase';

interface SupabaseLikeError {
  message?: string;
  code?: string;
  status?: number;
  name?: string;
  error_description?: string;
  details?: string;
  hint?: string;
}

export function formatSupabaseError(err: unknown, lang: Language = 'en', fallback?: string): string {
  const isBn = lang === 'bn';

  if (!err) {
    return fallback || (isBn ? 'একটি অপ্রত্যাশিত ত্রুটি ঘটেছে।' : 'An unexpected error occurred.');
  }

  const e = (typeof err === 'object' ? err : { message: String(err) }) as SupabaseLikeError;
  const rawMessage = (e.message || e.error_description || (typeof err === 'string' ? err : '') || '').trim();
  const msgLower = rawMessage.toLowerCase();
  const codeLower = (e.code || '').toLowerCase();
  const nameLower = (e.name || '').toLowerCase();

  // 1. Offline check
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return isBn
      ? 'আপনার ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে। সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
      : 'You appear to be offline. Please check your internet connection and try again.';
  }

  // 2. Aborted / Cancelled request (do not report as full Supabase outage)
  if (nameLower.includes('aborterror') || codeLower === 'abort_err' || msgLower.includes('aborted')) {
    return isBn
      ? 'অনুরোধটি বাতিল বা সময়সীমা অতিক্রম হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
      : 'The request was cancelled or timed out before completing. Please try again.';
  }

  // 3. Invalid credentials
  if (
    msgLower.includes('invalid login credentials') ||
    codeLower === 'invalid_credentials' ||
    msgLower.includes('invalid_grant')
  ) {
    return isBn
      ? 'ইমেইল অথবা পাসওয়ার্ড সঠিক নয়। অনুগ্রহ করে তথ্য যাচাই করে আবার চেষ্টা করুন।'
      : 'Invalid email or password. Please check your credentials and try again.';
  }

  // 4. Email not confirmed
  if (msgLower.includes('email not confirmed') || codeLower === 'email_not_confirmed') {
    return isBn
      ? 'আপনার ইমেইল এখনো যাচাই করা হয়নি। অনুগ্রহ করে ইনবক্সের ভেরিফিকেশন লিংকটি দেখুন।'
      : 'Email not confirmed. Please open the verification link sent to your email inbox before signing in.';
  }

  // 5. Duplicate registration
  if (msgLower.includes('already registered') || codeLower === 'user_already_exists') {
    return isBn
      ? 'এই ইমেইল দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট তৈরি করা আছে। অনুগ্রহ করে লগইন করুন।'
      : 'An account with this email already exists. Please sign in instead.';
  }

  // 6. Weak password
  if (
    nameLower.includes('authweakpassworderror') ||
    codeLower === 'weak_password' ||
    msgLower.includes('password should be at least')
  ) {
    return isBn
      ? 'পাসওয়ার্ডটি অত্যন্ত দুর্বল। অনুগ্রহ করে কমপক্ষে ৬ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন।'
      : 'Password is too weak. Please choose a stronger password with at least 6 characters.';
  }

  // 7. Rate limits
  if (
    e.status === 429 ||
    msgLower.includes('rate limit') ||
    codeLower === 'over_email_send_rate_limit' ||
    codeLower === 'over_request_rate_limit'
  ) {
    return isBn
      ? 'অতিরিক্ত অনুরোধ পাঠানো হয়েছে। অনুগ্রহ করে এক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।'
      : 'Too many requests in a short time. Please wait a minute and try again.';
  }

  // 8. Invalid API key
  if (
    msgLower.includes('invalid api key') ||
    msgLower.includes('no api key found') ||
    msgLower.includes('apikey')
  ) {
    return isBn
      ? 'সুপাবেজ পাবলিক API কী (apikey) সঠিক নয়। কনফিগারেশন যাচাই করুন।'
      : 'Supabase API key was rejected. Please verify your VITE_SUPABASE_ANON_KEY publishable key.';
  }

  // 9. Database schema / RLS / RPC specific errors (never treat as network outage)
  if (codeLower === '42p17' || msgLower.includes('infinite recursion')) {
    return isBn
      ? `ডাটাবেজ RLS নীতিতে পুনরাবৃত্তি (42P17) পাওয়া গেছে: ${rawMessage}`
      : `Database RLS policy recursion detected (42P17): ${rawMessage}`;
  }

  if (codeLower === '42501' || msgLower.includes('row-level security') || msgLower.includes('permission denied')) {
    const detailParts = [rawMessage, e.details, e.hint].filter(
      (part): part is string => typeof part === 'string' && part.trim().length > 0
    );
    const exactDetail = detailParts.join(' — ') || 'Permission denied by RLS policy.';
    return isBn
      ? `সুপাবেজ RLS নীতি ত্রুটি (${e.code || '42501'}): ${exactDetail}`
      : `Row Level Security error (${e.code || '42501'}): ${exactDetail}`;
  }

  if (codeLower === '42p01' || codeLower === 'pgrst205' || msgLower.includes('could not find the table')) {
    return isBn
      ? `ডাটাবেজ টেবিল পাওয়া যায়নি: ${rawMessage}`
      : `Database table not found in schema cache: ${rawMessage}`;
  }

  if (
    codeLower === 'pgrst204' ||
    codeLower === '42703' ||
    (msgLower.includes('could not find the') && msgLower.includes('column')) ||
    (msgLower.includes('column') && msgLower.includes('does not exist'))
  ) {
    return isBn
      ? `ডাটাবেজ কলাম মিলছে না (${e.code || 'Schema'}): ${rawMessage}`
      : `Database column mismatch (${e.code || 'Schema'}): ${rawMessage}`;
  }

  if (codeLower === '23503' || msgLower.includes('foreign key constraint')) {
    return isBn
      ? 'এই রেকর্ডটি অন্য লেনদেন বা তথ্যের সাথে যুক্ত থাকায় মুছে ফেলা যাচ্ছে না।'
      : 'This record is linked to existing financial entries and cannot be deleted.';
  }

  if (codeLower === '23505' || msgLower.includes('duplicate key')) {
    return isBn
      ? 'একই তথ্য ইতিমধ্যে সংরক্ষিত রয়েছে।'
      : 'A matching record already exists.';
  }

  if (codeLower === '23514' || codeLower === '23502' || codeLower === '22p02') {
    return isBn
      ? `তথ্যের ধরন বা আবশ্যকীয় ক্ষেত্র সঠিক নয় (${e.code}): ${rawMessage}`
      : `Invalid field value or missing required database field (${e.code}): ${rawMessage}`;
  }

  if (codeLower === 'pgrst202' || msgLower.includes('could not find the function')) {
    return isBn
      ? `ডাটাবেজ RPC ফাংশন পাওয়া যায়নি: ${rawMessage}`
      : `Database RPC function not found: ${rawMessage}`;
  }

  // 10. Specific Fetch / Network error with diagnostic endpoint info
  const isFetchFailure =
    nameLower.includes('authretryablefetcherror') ||
    (e.status === 0 && !codeLower) ||
    msgLower.includes('networkerror') ||
    msgLower.includes('failed to fetch') ||
    msgLower.includes('load failed') ||
    msgLower.includes('network request failed') ||
    msgLower.includes('err_name_not_resolved') ||
    msgLower.includes('err_connection') ||
    msgLower === '{}';

  if (isFetchFailure) {
    const lastFail = getLastFailedSupabaseRequest();
    const endpointHint = lastFail
      ? ` (${lastFail.method} ${lastFail.url.replace(/^https?:\/\/[^/]+/, '')}: ${lastFail.errorName || 'FetchError'}${
          lastFail.errorMessage ? ` - ${lastFail.errorMessage}` : ''
        })`
      : '';

    return isBn
      ? `একটি সুপাবেজ অনুরোধ ব্যর্থ হয়েছে${endpointHint}। ব্রাউজার ট্র্যাকিং প্রটেকশন/অ্যাড-ব্লকার, ভিপিএন বা সুপাবেজ প্রজেক্ট সক্রিয় আছে কি না যাচাই করুন।`
      : `A Supabase request failed${endpointHint}. Check if browser tracking protection/ad-blockers, VPN, or a paused Supabase project is blocking the connection.`;
  }

  return rawMessage || fallback || (isBn ? 'অনুরোধ সম্পন্ন করা যায়নি।' : 'Request could not be completed.');
}
