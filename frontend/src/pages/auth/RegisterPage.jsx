import React from 'react';
import { Link } from 'react-router-dom';

export default function RegisterPage() {
  return <main className="flex min-h-screen items-center justify-center bg-[#E6F5F8] p-5">
    <section className="w-full max-w-lg rounded-3xl border border-[#cfe9f0] bg-white p-8 text-center shadow-xl">
      <p className="text-xs font-bold uppercase tracking-widest text-[#1B8FC0]">CivicPulse accounts</p>
      <h1 className="mt-2 text-3xl font-extrabold text-[#0B5A9C]">Invitation required</h1>
      <p className="mt-4 text-sm leading-6 text-slate-600">Accounts are created by authorized administrators. If you have an invitation, open its activation link to set your password.</p>
      <Link to="/login" className="mt-6 inline-flex rounded-full bg-[#0B5A9C] px-5 py-3 text-sm font-bold text-white">Back to sign in</Link>
    </section>
  </main>;
}
