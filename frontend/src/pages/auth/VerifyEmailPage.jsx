import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { api } from '../../services/api';

export default function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState('checking');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const [resendError, setResendError] = useState('');
  useEffect(() => { setEmail(searchParams.get('email') || ''); }, [searchParams]);
  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (!token) { setStatus('invalid'); return; }
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    api.auth.verifyEmail(token).then((result) => setStatus(result.status === 'already_verified' ? 'already' : 'verified'))
      .catch((error) => setStatus(error.code === 'verification_token_expired' ? 'expired' : error.code === 'verification_token_used' ? 'used' : 'invalid'));
  }, []);
  async function resend(event) {
    event.preventDefault(); setBusy(true); setResendError('');
    try { await api.auth.resendVerification(email); setResent(true); }
    catch (error) { setResendError(error.code === 'rate_limited' ? 'Please wait before requesting another email.' : 'We could not send another email right now. Try again shortly.'); }
    finally { setBusy(false); }
  }
  const copy = {
    checking: ['Verifying your email...', 'Please wait while we check your link.'],
    verified: ['Email verified', 'Your account is ready. You can now sign in.'],
    already: ['Email already verified', 'This email address has already been verified. You can sign in.'],
    expired: ['Link expired', 'This verification link has expired. Request a new one below.'],
    used: ['Link already used', 'This link has already been used. If verification did not complete, request a fresh link.'],
    invalid: ['Link not recognized', 'This verification link is invalid. Request a fresh link below.'],
  }[status];
  return <main className="min-h-screen bg-[#E6F5F8] px-4 py-10 sm:grid sm:place-items-center"><section className="mx-auto w-full max-w-lg rounded-3xl border border-[#cfe9f0] bg-white p-8 shadow-xl">
    <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#E6F5F8] text-[#0B5A9C]"><MailCheck size={24}/></div>
    <h1 className="mt-5 text-2xl font-extrabold text-[#0B5A9C]">{copy[0]}</h1><p className="mt-3 text-sm leading-6 text-slate-600">{copy[1]}</p>
    {['expired','used','invalid'].includes(status) && <form onSubmit={resend} className="mt-6 space-y-3"><label className="block text-sm font-semibold text-slate-700">Account email<input className="mt-2 w-full rounded-xl border border-[#cfe9f0] px-4 py-3" type="email" required maxLength={255} autoComplete="email" value={email} onChange={(event)=>setEmail(event.target.value)}/></label><button disabled={busy} className="min-h-11 w-full rounded-xl border border-[#0B5A9C] px-4 font-semibold text-[#0B5A9C] disabled:opacity-50">{busy?'Sending...':'Resend verification email'}</button>{resent&&<p role="status" className="text-sm text-emerald-700">If an unverified resident account exists, a verification email has been requested. Check your inbox shortly.</p>}{resendError&&<p role="alert" className="text-sm text-rose-700">{resendError}</p>}</form>}
    {status !== 'checking' && <Link to="/login" className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[#0B5A9C] px-4 font-semibold text-white">Go to sign in</Link>}
  </section></main>;
}
