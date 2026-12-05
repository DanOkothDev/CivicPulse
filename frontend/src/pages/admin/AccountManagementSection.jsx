import { useEffect, useMemo, useState } from 'react';
import { Search, ShieldOff, Building2 } from 'lucide-react';
import { api } from '../../services/api';

const PAGE_SIZE = 20;
const INPUT = 'w-full rounded-xl border border-[#cfe9f0] bg-white px-3 py-2.5 text-sm text-[#4a4a4a] focus:border-[#1B8FC0] focus:outline-none focus:ring-2 focus:ring-[#38C6DC]/20';

/** A role-filtered account list backed by the API's page/per_page parameters. */
export default function AccountManagementSection({
  title,
  role,
  countyFilter = false,
  departmentFilter = false,
  canDeactivate = false,
  canAssignDepartment = false,
  countyId = null,
}) {
  const [rows, setRows] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [county, setCounty] = useState('');
  const [department, setDepartment] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [departmentChoice, setDepartmentChoice] = useState('');
  const [savingDepartment, setSavingDepartment] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api.admin.listUsers({ role, page, per_page: PAGE_SIZE });
      setRows(Array.isArray(result) ? result : (result?.items || []));
    } catch (cause) {
      setError(cause.message || `Could not load ${title.toLowerCase()}.`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [role, page]);

  useEffect(() => {
    if (!canAssignDepartment || !countyId) return undefined;
    let active = true;
    api.reference.getDepartments(Number(countyId))
      .then((result) => { if (active) setDepartments(Array.isArray(result) ? result : (result?.items || [])); })
      .catch((cause) => { if (active) setError(cause.message || 'Could not load county departments.'); });
    return () => { active = false; };
  }, [canAssignDepartment, countyId]);

  const countiesOnPage = useMemo(() => [...new Set(rows.map((row) => row.county?.name).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [rows]);
  const departmentsOnPage = useMemo(() => [...new Set(rows.map((row) => row.department?.name).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [rows]);

  const visibleRows = rows.filter((row) => {
    const normalized = query.trim().toLocaleLowerCase();
    const matchesQuery = !normalized
      || row.name?.toLocaleLowerCase().includes(normalized)
      || row.email?.toLocaleLowerCase().includes(normalized);
    return matchesQuery
      && (!countyFilter || !county || row.county?.name === county)
      && (!departmentFilter || !department || row.department?.name === department);
  });

  const deactivate = async (account) => {
    if (!window.confirm(`Deactivate ${account.name}'s account? They will no longer be able to sign in.`)) return;
    setBusyId(account.id);
    setError('');
    try {
      await api.admin.deactivateAccount(account.id);
      await load();
    } catch (cause) {
      setError(cause.message || 'Could not deactivate this account.');
    } finally {
      setBusyId(null);
    }
  };

  const saveDepartment = async (account) => {
    if (!departmentChoice) return;
    setSavingDepartment(true);
    setError('');
    try {
      await api.admin.updateUserDepartment(account.id, Number(departmentChoice));
      setEditingId(null);
      await load();
    } catch (cause) {
      setError(cause.message || 'Could not update this department assignment.');
    } finally {
      setSavingDepartment(false);
    }
  };

  return <section className="overflow-hidden rounded-3xl border border-[#cfe9f0] bg-white/90 shadow-[0_10px_30px_-14px_rgba(11,90,156,0.25)]" aria-labelledby={`accounts-${role}`}>
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#cfe9f0] bg-[#E6F5F8]/70 p-5">
      <div><h2 id={`accounts-${role}`} className="text-lg font-extrabold text-[#0B5A9C]">{title}</h2><p className="mt-1 text-xs text-[#5F5F5F]">{loading ? 'Loading accounts…' : `${rows.length} account${rows.length === 1 ? '' : 's'} on this page`}</p></div>
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <label className="relative sm:w-64"><span className="sr-only">Search {title.toLowerCase()} on this page</span><Search aria-hidden="true" className="absolute left-3 top-3 h-4 w-4 text-[#1B8FC0]"/><input className={`${INPUT} pl-9`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search this page" /></label>
        {countyFilter && <label><span className="sr-only">Filter by county on this page</span><select className={`${INPUT} sm:min-w-44`} value={county} onChange={(event) => setCounty(event.target.value)}><option value="">All counties on page</option>{countiesOnPage.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>}
        {departmentFilter && <label><span className="sr-only">Filter by department on this page</span><select className={`${INPUT} sm:min-w-44`} value={department} onChange={(event) => setDepartment(event.target.value)}><option value="">All departments on page</option>{departmentsOnPage.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>}
      </div>
    </header>
    {error && <p role="alert" className="m-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    {loading ? <p role="status" className="p-6 text-sm text-[#5F5F5F]">Loading {title.toLowerCase()}…</p>
      : visibleRows.length === 0 ? <p className="p-6 text-sm text-[#5F5F5F]">{rows.length ? 'No accounts on this page match your search or filter.' : `No ${title.toLowerCase()} found.`}</p>
        : <div className="overflow-x-auto"><table className="min-w-full divide-y divide-[#cfe9f0] text-left"><thead className="bg-[#E6F5F8]/50"><tr>{['Account', 'County', 'Department', 'Actions'].map((heading) => <th key={heading} scope="col" className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-[#5F5F5F]">{heading}</th>)}</tr></thead><tbody className="divide-y divide-[#cfe9f0]/70">{visibleRows.map((account) => <tr key={account.id} className="align-top hover:bg-[#E6F5F8]/40"><td className="px-4 py-4"><p className="text-sm font-bold text-slate-900">{account.name}</p><p className="mt-1 text-xs text-slate-500">{account.email}</p><span className="mt-2 inline-flex rounded-full bg-cyan-50 px-2.5 py-1 text-[11px] font-semibold capitalize text-[#0B5A9C]">{account.role === 'admin' ? 'County administrator' : account.role}</span></td><td className="px-4 py-4 text-sm text-slate-600">{account.county?.name || '—'}</td><td className="px-4 py-4 text-sm text-slate-600">{account.department?.name || '—'}</td><td className="px-4 py-4"><div className="flex flex-wrap gap-2">{canAssignDepartment && <>{editingId === account.id ? <><select aria-label={`Department for ${account.name}`} className="max-w-48 rounded-lg border border-[#cfe9f0] p-2 text-xs" value={departmentChoice} onChange={(event) => setDepartmentChoice(event.target.value)}><option value="">Select department</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><button type="button" onClick={() => saveDepartment(account)} disabled={!departmentChoice || savingDepartment} className="rounded-full bg-[#0B5A9C] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{savingDepartment ? 'Saving…' : 'Save'}</button><button type="button" onClick={() => setEditingId(null)} className="rounded-full border border-slate-300 px-3 py-2 text-xs font-semibold">Cancel</button></> : <button type="button" onClick={() => { setEditingId(account.id); setDepartmentChoice(String(account.department_id || '')); }} className="rounded-full border border-[#1B8FC0]/40 px-3 py-2 text-xs font-semibold text-[#0B5A9C]">Change department</button>}</>}{canDeactivate && <button type="button" onClick={() => deactivate(account)} disabled={busyId === account.id} className="inline-flex items-center gap-1 rounded-full border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50" aria-label={`Deactivate ${account.name}`}><ShieldOff className="h-3.5 w-3.5"/>{busyId === account.id ? 'Deactivating…' : 'Deactivate'}</button>}{!canAssignDepartment && !canDeactivate && <span className="inline-flex items-center gap-1 text-xs text-slate-400"><Building2 className="h-3.5 w-3.5"/>View only</span>}</div></td></tr>)}</tbody></table></div>}
    <footer className="flex items-center justify-between gap-3 border-t border-[#cfe9f0] p-4"><p className="text-xs text-slate-500">Search and filters apply to the current server page. Use pagination to browse more accounts.</p><nav aria-label={`${title} pagination`} className="flex shrink-0 items-center gap-2"><button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page === 1 || loading} className="rounded-full border border-[#cfe9f0] px-3 py-2 text-xs font-semibold text-[#0B5A9C] disabled:opacity-40">Previous</button><span aria-live="polite" className="text-xs font-semibold text-slate-600">Page {page}</span><button type="button" onClick={() => setPage((current) => current + 1)} disabled={loading || rows.length < PAGE_SIZE} className="rounded-full border border-[#cfe9f0] px-3 py-2 text-xs font-semibold text-[#0B5A9C] disabled:opacity-40">Next</button></nav></footer>
  </section>;
}
