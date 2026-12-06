import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { api } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import AdminAnalyticsDashboard from './AdminAnalyticsDashboard';
import AccountManagementSection from './AccountManagementSection';

const INPUT = 'mt-1 w-full rounded-xl border border-[#cfe9f0] bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-[#1B8FC0] focus:outline-none focus:ring-2 focus:ring-[#38C6DC]/20';
const TABS = [['analytics', 'National analytics'], ['county-admins', 'County Administrators'], ['authorities', 'Department Authorities'], ['verifiers', 'Verifiers'], ['invite', 'Invite official account']];

export default function NationalAdminDashboard() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const activeTab = TABS.some(([key]) => key === requestedTab) ? requestedTab : 'analytics';
  const [counties, setCounties] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loadingCounties, setLoadingCounties] = useState(true);
  const [countyError, setCountyError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ name: '', email: '', role: 'admin', county_id: '', department_id: '' });

  useEffect(() => {
    let active = true;
    api.reference.getCounties()
      .then((rows) => { if (active) setCounties(Array.isArray(rows) ? rows : (rows?.items || [])); })
      .catch((cause) => { if (active) setCountyError(cause.message || 'Could not load counties.'); })
      .finally(() => { if (active) setLoadingCounties(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (form.role !== 'authority' || !form.county_id) { setDepartments([]); return undefined; }
    let active = true;
    setDepartments([]);
    api.reference.getDepartments(Number(form.county_id))
      .then((rows) => { if (active) setDepartments(Array.isArray(rows) ? rows : (rows?.items || [])); })
      .catch((cause) => { if (active) setError(cause.message || 'Could not load departments.'); });
    return () => { active = false; };
  }, [form.role, form.county_id]);

  const update = (key, value) => setForm((current) => ({
    ...current,
    [key]: value,
    ...(key === 'county_id' ? { department_id: '' } : {}),
  }));

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const invitation = await api.community.inviteAccount({
        name: form.name.trim(),
        email: form.email.trim(),
        role: form.role,
        county_id: Number(form.county_id),
        ...(form.role === 'authority' ? { department_id: Number(form.department_id) } : {}),
      });
      toast.success(`Invitation sent to ${invitation.email}. Activation expires ${new Date(invitation.expires_at).toLocaleString()}.`);
      setForm({ name: '', email: '', role: 'admin', county_id: '', department_id: '' });
    } catch (cause) {
      setError(cause.message || 'Could not send the account invitation.');
    } finally {
      setSaving(false);
    }
  };

  const accountSections = {
    'county-admins': <AccountManagementSection title="County Administrators" role="admin" countyFilter canDeactivate />,
    authorities: <AccountManagementSection title="Department Authorities" role="authority" countyFilter departmentFilter />,
    verifiers: <AccountManagementSection title="Verifiers" role="verifier" countyFilter />,
  };

  return <main className="mx-auto max-w-7xl space-y-7 p-4 sm:p-8">
    <header className="rounded-3xl bg-gradient-to-br from-[#0B5A9C] to-[#1B8FC0] p-6 text-white shadow-lg sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[.18em] text-cyan-100">National administration</p>
      <h1 id="national-admin-title" className="mt-2 text-3xl font-extrabold">National administration</h1>
      <p className="mt-2 max-w-2xl text-sm text-blue-50">Oversee county operations and provision official accounts through secure invitations.</p>
    </header>

    <nav className="flex gap-2 overflow-x-auto border-b border-slate-200" aria-label="National admin sections">
      {TABS.map(([tab, label]) => <button key={tab} type="button" data-tour={`national-admin-${tab}`} onClick={() => setSearchParams(tab === 'analytics' ? {} : { tab })} aria-current={activeTab === tab ? 'page' : undefined} className={`shrink-0 cursor-pointer border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${activeTab === tab ? 'border-[#1B8FC0] text-[#0B5A9C]' : 'border-transparent text-slate-500 hover:bg-cyan-50/70 hover:text-slate-800'}`}>{label}</button>)}
    </nav>

    {activeTab === 'analytics' && <AdminAnalyticsDashboard />}
    {accountSections[activeTab]}
    {activeTab === 'invite' && <section className="mx-auto max-w-3xl rounded-3xl border border-[#cfe9f0] bg-white/90 p-5 shadow-sm sm:p-7">
      <div className="mb-5 flex items-center gap-3"><span className="rounded-xl bg-cyan-50 p-2 text-[#0B5A9C]"><UserPlus size={20}/></span><div><h2 className="text-lg font-extrabold text-[#0B5A9C]">Invite an official account</h2><p className="text-sm text-slate-600">The invitee activates their account using a time-limited secure link.</p></div></div>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-semibold text-slate-700">Full name<input required maxLength={120} autoComplete="name" className={INPUT} value={form.name} onChange={(event) => update('name', event.target.value)} /></label>
        <label className="block text-sm font-semibold text-slate-700">Email address<input required type="email" maxLength={255} autoComplete="email" className={INPUT} value={form.email} onChange={(event) => update('email', event.target.value)} /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold text-slate-700">Account type<select className={INPUT} value={form.role} onChange={(event) => update('role', event.target.value)}><option value="admin">County Administrator</option><option value="authority">Department Authority</option><option value="verifier">Verifier</option></select></label>
          <label className="block text-sm font-semibold text-slate-700">County<select required disabled={loadingCounties} className={INPUT} value={form.county_id} onChange={(event) => update('county_id', event.target.value)}><option value="">{loadingCounties ? 'Loading counties…' : 'Select county'}</option>{counties.map((county) => <option key={county.id} value={county.id}>{county.name}</option>)}</select></label>
        </div>
        {form.role === 'authority' && <label className="block text-sm font-semibold text-slate-700">Department<select required disabled={!form.county_id} className={INPUT} value={form.department_id} onChange={(event) => update('department_id', event.target.value)}><option value="">Select department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>}
        {countyError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{countyError}</p>}
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
        <button type="submit" disabled={saving || loadingCounties || !counties.length || (form.role === 'authority' && (!form.department_id || !departments.length))} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-[#38C6DC] to-[#0B5A9C] px-4 text-sm font-bold text-white hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60">{saving ? 'Sending invitation…' : 'Send secure invitation'}</button>
      </form>
    </section>}
  </main>;
}
