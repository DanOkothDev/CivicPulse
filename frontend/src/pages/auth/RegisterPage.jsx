import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, UserRound } from 'lucide-react';
import { api } from '../../services/api';

const INPUT = 'mt-2 w-full rounded-xl border border-[#cfe9f0] bg-white px-4 py-3 text-sm text-slate-900 focus:border-[#1B8FC0] focus:outline-none focus:ring-2 focus:ring-[#38C6DC]/30';

export default function RegisterPage() {
  const [fields, setFields] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [deliveryUnavailable, setDeliveryUnavailable] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState('');
  const update = (event) => setFields({ ...fields, [event.target.name]: event.target.value });
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    try { const result = await api.auth.register(fields); setDeliveryUnavailable(result.email_status === 'unavailable'); setSent(true); }
    catch (cause) { setError(cause.message || 'We could not create your account. Please try again.'); }
    finally { setBusy(false); }
  }
  async function resend() {
    setBusy(true); setError('');
    try { await api.auth.resendVerification(fields.email); setResent(true); }
    catch (cause) { setError(cause.code === 'rate_limited' ? 'Please wait before requesting another email.' : 'We could not send another email right now. Try again shortly.'); }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-[#E6F5F8] px-4 py-10 sm:grid sm:place-items-center">
    <section className="mx-auto w-full max-w-lg rounded-3xl border border-[#cfe9f0] bg-white p-7 shadow-xl sm:p-10">
      <p className="text-xs font-bold uppercase tracking-widest text-[#1B8FC0]">CivicPulse residents</p>
      {sent ? <div aria-live="polite">
        <div className="mt-5 grid h-12 w-12 place-items-center rounded-2xl bg-[#E6F5F8] text-[#0B5A9C]"><Mail size={24} /></div>
        <h1 className="mt-5 text-2xl font-extrabold text-[#0B5A9C]">Check your email</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">{deliveryUnavailable ? <>Your account was created, but we could not queue the verification email to <strong>{fields.email}</strong>. Request a new email below.</> : <>We sent a verification link to <strong>{fields.email}</strong>. Verify your email before signing in. The link expires in 24 hours.</>}</p>
        {resent && <p role="status" className="mt-3 text-sm text-emerald-700">If an unverified account exists, a new verification email has been requested. Check your inbox shortly.</p>}
        {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
        <button type="button" disabled={busy || resent} onClick={resend} className="mt-6 min-h-11 w-full rounded-xl border border-[#0B5A9C] px-4 font-semibold text-[#0B5A9C] disabled:opacity-50">{busy ? 'Sending…' : resent ? 'Email requested' : 'Resend verification email'}</button>
        <Link to="/login" className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[#0B5A9C] px-4 font-semibold text-white">Return to sign in</Link>
      </div> : <>
        <h1 className="mt-2 text-3xl font-extrabold text-[#0B5A9C]">Create a resident account</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">You’ll need to verify your email before using CivicPulse. Official accounts require an administrator invitation.</p>
        <form onSubmit={submit} className="mt-7 space-y-4">
          <label className="block text-sm font-semibold text-slate-700">Full name<span className="relative block"><UserRound aria-hidden="true" size={17} className="absolute left-3 top-5 text-[#1B8FC0]"/><input className={`${INPUT} pl-10`} name="name" autoComplete="name" required maxLength={120} value={fields.name} onChange={update}/></span></label>
          <label className="block text-sm font-semibold text-slate-700">Email address<span className="relative block"><Mail aria-hidden="true" size={17} className="absolute left-3 top-5 text-[#1B8FC0]"/><input className={`${INPUT} pl-10`} name="email" type="email" autoComplete="email" required maxLength={255} value={fields.email} onChange={update}/></span></label>
          <label className="block text-sm font-semibold text-slate-700">Password<input className={INPUT} name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} value={fields.password} onChange={update}/><span className="mt-1 block text-xs font-normal text-slate-500">Use at least 10 characters.</span></label>
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          <button disabled={busy} className="min-h-12 w-full rounded-xl bg-[#0B5A9C] px-4 font-semibold text-white disabled:opacity-60">{busy ? 'Creating account…' : 'Create resident account'}</button>
        </form>
      </>}
      <p className="mt-7 text-center text-sm text-slate-600">Already have an account? <Link to="/login" className="font-bold text-[#0B5A9C]">Sign in</Link></p>
    </section>
  </main>;
}
