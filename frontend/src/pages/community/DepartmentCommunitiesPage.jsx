import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { communityService } from '../../services/communityService';

const card = 'rounded-3xl border border-[#cfe9f0] bg-white/90 p-5 shadow-sm';

export default function DepartmentCommunitiesPage() {
  const { role, user } = useAuth();
  const [items, setItems] = useState([]);
  const [privateItems, setPrivateItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([
      communityService.listCommunities(),
      role === 'resident' ? communityService.listPrivateFeedback() : Promise.resolve({ items: [] }),
    ]).then(([communities, feedback]) => {
      if (alive) {
        setItems(communities.items || []);
        setPrivateItems(feedback.items || []);
      }
    }).catch((cause) => alive && setError(cause.message || 'Could not load department communities.'))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [role]);

  const base = role === 'resident' ? '/communities'
    : role === 'authority' ? '/authority/community'
      : role === 'verifier' ? '/verifier/community' : '/admin/community';

  return <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
    <header><p className="text-xs font-bold uppercase tracking-wider text-[#1B8FC0]">Civic engagement</p>
      <h1 className="mt-1 text-3xl font-extrabold text-[#0B5A9C]">Department communities</h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">Connect with county departments, share feedback and follow official service updates.</p></header>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
    {loading ? <p role="status">Loading department communities…</p> : items.length ? <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label="Department communities">
      {items.map((item) => <article className={card} key={item.id}>
        <p className="text-xs font-bold uppercase tracking-wide text-[#1B8FC0]">County department</p>
        <h2 className="mt-2 text-xl font-extrabold text-slate-900">{item.department}</h2>
        <p className="mt-1 text-sm text-slate-600">{item.is_member ? 'You are a member' : role === 'resident' ? 'Join to participate in public discussions and see announcements.' : 'Department community'}</p>
        <Link className="mt-4 inline-flex rounded-full bg-[#0B5A9C] px-4 py-2 text-sm font-bold text-white" to={`${base}/${item.id}`}>Open community</Link>
      </article>)}
    </section> : <p className={card}>No department communities are available for this account.</p>}
    {role === 'admin' && <CommunityAdminPanel user={user}/>}
    {role === 'resident' && <section className="space-y-3" aria-labelledby="private-tracking"><h2 id="private-tracking" className="text-xl font-bold text-[#0B5A9C]">Your private feedback</h2>
      {privateItems.length ? privateItems.map((item) => <Link key={item.id} to={`/communities/${item.community_id}`} className={`${card} block`}><span className="text-xs font-bold uppercase text-violet-700">Private · {item.status.replaceAll('_',' ')}</span><h3 className="mt-1 font-bold">{item.title}</h3><p className="text-sm text-slate-600">{item.department}</p><p className="mt-2 text-sm">{item.body}</p>{item.responses?.map((response) => <p key={response.id} className="mt-2 rounded-lg bg-blue-50 p-3 text-sm"><b>Department response:</b> {response.body}</p>)}</Link>) : <p className="text-sm text-slate-600">You have not submitted private feedback.</p>}</section>}
  </main>;
}

function CommunityAdminPanel({ user }) {
  const [county, setCounty] = useState(user?.county_id ? String(user.county_id) : '');
  const [counties, setCounties] = useState([]);
  const [audit, setAudit] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    const requests = [communityService.listCommunityAudit()];
    if (user?.county_id == null) requests.push(api.reference.getCounties());
    Promise.all(requests).then(([auditResult, countyRows]) => {
      if (!active) return;
      setAudit(auditResult.items || []);
      if (countyRows) setCounties(Array.isArray(countyRows) ? countyRows : (countyRows.items || []));
    }).catch((cause) => {
      if (active) setError(cause.message || 'Could not load Community administration data.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user?.county_id]);

  async function provision() {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await communityService.provisionCommunities(county ? { county_id: Number(county) } : {});
      setMessage(`Provisioned ${result.created} new department communities.`);
    } catch (cause) {
      setError(cause.message || 'Could not provision department communities.');
    } finally { setBusy(false); }
  }

  return <section className="grid gap-4 lg:grid-cols-2" aria-label="Community administration">
    <div className="rounded-3xl border border-[#cfe9f0] bg-white p-5 shadow-sm">
      <h2 className="text-xl font-bold text-[#0B5A9C]">Department community provisioning</h2>
      <p className="mt-1 text-sm text-slate-600">Provision any missing official community for existing departments. Safe to repeat.</p>
      {user?.county_id == null && <label className="mt-3 block text-sm">County scope<select aria-label="Provisioning county" value={county} onChange={(event) => setCounty(event.target.value)} className="mt-1 w-full rounded-lg border p-2"><option value="">All counties</option>{counties.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      <button disabled={busy} onClick={provision} className="mt-4 rounded-full bg-gradient-to-br from-[#38C6DC] to-[#0B5A9C] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Provisioning…' : 'Provision communities'}</button>
    </div>
    <div className="rounded-3xl border border-[#cfe9f0] bg-white p-5 shadow-sm">
      <h2 className="text-xl font-bold text-[#0B5A9C]">Community audit</h2>
      {error && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
      {loading ? <p role="status" className="mt-3 text-sm text-slate-600">Loading Community audit…</p> : <div className="mt-3 max-h-96 space-y-2 overflow-y-auto">
        {audit.slice(0, 12).map((entry) => <p key={entry.id} className="rounded-xl bg-slate-50 p-3 text-xs"><b>{entry.action.replaceAll('_', ' ')}</b> · {entry.actor_name} · {new Date(entry.created_at).toLocaleString()}</p>)}
        {!audit.length && <p className="text-sm text-slate-600">No Community administration actions recorded.</p>}
      </div>}
    </div>
  </section>;
}
