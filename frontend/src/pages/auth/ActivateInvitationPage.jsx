import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../../services/api';

export default function ActivateInvitationPage() {
  const navigate=useNavigate(); const [password,setPassword]=useState(''); const [confirm,setConfirm]=useState('');
  const [error,setError]=useState(''); const [busy,setBusy]=useState(false);
  const token=typeof window!=='undefined'?new URLSearchParams(window.location.hash.slice(1)).get('token'):null;
  async function submit(event){event.preventDefault();setError('');if(!token){setError('This invitation link is incomplete. Ask your administrator for a new one.');return;}if(password.length<10){setError('Use at least 10 characters for your password.');return;}if(password!==confirm){setError('The passwords do not match.');return;}setBusy(true);try{await api.auth.activateInvitation({token,password});window.history.replaceState(null,'',`${window.location.pathname}`);navigate('/login',{replace:true,state:{invitationActivated:true}});}catch(cause){setError(cause.message||'This invitation could not be activated.');}finally{setBusy(false);}}
  return <main className="flex min-h-screen items-center justify-center bg-[#E6F5F8] p-5"><form onSubmit={submit} className="w-full max-w-lg space-y-4 rounded-3xl border border-[#cfe9f0] bg-white p-8 shadow-xl">
    <p className="text-xs font-bold uppercase tracking-widest text-[#1B8FC0]">Account setup</p><h1 className="text-3xl font-extrabold text-[#0B5A9C]">Activate your account</h1>
    <label className="block text-sm font-semibold">Create password<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 w-full rounded-xl border p-3"/></label>
    <label className="block text-sm font-semibold">Confirm password<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={confirm} onChange={e=>setConfirm(e.target.value)} className="mt-1 w-full rounded-xl border p-3"/></label>
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <button disabled={busy} className="w-full rounded-full bg-[#0B5A9C] px-5 py-3 font-bold text-white disabled:opacity-50">{busy?'Activating…':'Set password and activate'}</button>
    <p className="text-center text-sm text-slate-600"><Link className="font-bold text-[#0B5A9C]" to="/login">Back to sign in</Link></p>
  </form></main>;
}
