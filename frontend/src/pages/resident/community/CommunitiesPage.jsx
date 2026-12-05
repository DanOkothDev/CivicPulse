import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, UsersRound } from 'lucide-react';
import CommunityHeader from '../../../components/community/CommunityHeader';
import CommunityGroupCard from '../../../components/community/CommunityGroupCard';
import { useToast } from '../../../context/ToastContext';
import { communityService } from '../../../services/communityService';

const PER_PAGE = 12;

export default function CommunitiesPage() {
  const toast = useToast();
  const [groups, setGroups] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [joiningId, setJoiningId] = useState(null);

  const loadGroups = useCallback(async (nextPage = page, nextSearch = search) => {
    setLoading(true);
    setError(null);
    try {
      const result = await communityService.listGroups({ page: nextPage, per_page: PER_PAGE, search: nextSearch });
      setGroups(result.items || []);
      setPage(result.page);
      setTotal(result.total);
    } catch (loadError) {
      setError(loadError);
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => { loadGroups(1, search); }, [search]);

  const searchGroups = (event) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
    if (searchInput.trim() === search) loadGroups(1, searchInput.trim());
  };

  const createGroup = async (event) => {
    event.preventDefault();
    const name = groupName.trim();
    const detail = description.trim();
    if (!name || name.length > 120 || detail.length > 1000) {
      toast.error('Enter a group name up to 120 characters and a description up to 1000 characters.');
      return;
    }
    setCreating(true);
    try {
      await communityService.createGroup({ name, description: detail });
      toast.success('Your group is ready. You are a member.');
      setGroupName('');
      setDescription('');
      setShowCreate(false);
      setSearch('');
      setSearchInput('');
      await loadGroups(1, '');
    } catch (createError) {
      toast.error(`Could not create the group: ${createError.message}`);
    } finally {
      setCreating(false);
    }
  };

  const joinGroup = async (groupId) => {
    setJoiningId(groupId);
    try {
      await communityService.joinGroup(groupId);
      toast.success('You joined the group.');
      await loadGroups(page, search);
    } catch (joinError) {
      toast.error(`Could not join the group: ${joinError.message}`);
    } finally {
      setJoiningId(null);
    }
  };

  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE));

  return (
    <div className="space-y-6">
      <CommunityHeader
        title="Find your community"
        description="Meet neighbours, share local knowledge and take part in conversations across your county."
        action={(
          <button type="button" onClick={() => setShowCreate((shown) => !shown)} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-gradient-to-br from-[#38C6DC] to-[#0B5A9C] px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:brightness-105">
            <Plus className="h-4 w-4" aria-hidden="true" /> {showCreate ? 'Close form' : 'Create a group'}
          </button>
        )}
      />

      {showCreate && (
        <form onSubmit={createGroup} className="rounded-3xl border border-[#cfe9f0] bg-white/90 p-5 shadow-sm" aria-label="Create a community group">
          <h2 className="text-lg font-extrabold text-[#0B5A9C]">Start a group in your county</h2>
          <p className="mt-1 text-sm text-[#63777d]">Your county comes from your CivicPulse profile.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold text-[#40565d]">Group name
              <input required maxLength={120} value={groupName} onChange={(event) => setGroupName(event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#cfe9f0] bg-white px-3 py-2.5 focus:border-[#1B8FC0] focus:outline-none" />
            </label>
            <label className="text-sm font-semibold text-[#40565d]">Description
              <textarea maxLength={1000} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1.5 w-full resize-y rounded-xl border border-[#cfe9f0] bg-white px-3 py-2.5 focus:border-[#1B8FC0] focus:outline-none" />
            </label>
          </div>
          <div className="mt-4 flex justify-end">
            <button type="submit" disabled={creating} className="min-h-10 rounded-full bg-[#0B5A9C] px-5 py-2 text-sm font-bold text-white disabled:opacity-60">{creating ? 'Creating…' : 'Create group'}</button>
          </div>
        </form>
      )}

      <form onSubmit={searchGroups} className="flex flex-col gap-2 sm:flex-row" role="search">
        <label htmlFor="community-group-search" className="sr-only">Search groups</label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-[#1B8FC0]" aria-hidden="true" />
          <input id="community-group-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search group names and descriptions" className="min-h-11 w-full rounded-full border border-[#cfe9f0] bg-white px-10 py-2.5 text-sm text-[#40565d] placeholder:text-[#84969b] focus:border-[#1B8FC0] focus:outline-none" />
        </div>
        <button type="submit" className="min-h-11 rounded-full border border-[#b9dfe8] bg-white px-5 py-2.5 text-sm font-bold text-[#0B5A9C] hover:bg-[#f5fbfc]">Search</button>
      </form>

      {loading && <div role="status" className="rounded-3xl border border-[#cfe9f0] bg-white/80 p-8 text-center text-sm text-[#63777d]">Loading county groups…</div>}
      {!loading && error && (
        <div role="alert" className="rounded-3xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900">
          <p>{error.code === 'county_profile_required' ? 'Complete your county profile to see your community groups.' : `Could not load community groups: ${error.message}`}</p>
          {error.code === 'county_profile_required'
            ? <Link to="/profile" className="mt-3 inline-block font-bold underline">Complete your profile</Link>
            : <button type="button" onClick={() => loadGroups(page, search)} className="mt-3 font-bold underline">Try again</button>}
        </div>
      )}
      {!loading && !error && groups.length === 0 && (
        <div className="rounded-3xl border border-[#cfe9f0] bg-white/80 p-8 text-center">
          <UsersRound className="mx-auto h-9 w-9 text-[#1B8FC0]" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-extrabold text-[#0B5A9C]">{search ? 'No groups match your search' : 'No groups yet'}</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#63777d]">{search ? 'Try a different name or description.' : 'Create a group and invite county residents to start a local conversation.'}</p>
        </div>
      )}
      {!loading && !error && groups.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {groups.map((group) => <CommunityGroupCard key={group.id} group={group} onJoin={joinGroup} joining={joiningId === group.id} />)}
        </div>
      )}
      {!loading && !error && total > PER_PAGE && (
        <nav aria-label="Community group pages" className="flex items-center justify-between rounded-2xl border border-[#cfe9f0] bg-white/80 px-4 py-3">
          <button type="button" disabled={page <= 1} onClick={() => loadGroups(page - 1, search)} className="rounded-full px-3 py-2 text-sm font-bold text-[#0B5A9C] disabled:opacity-40">Previous</button>
          <span className="text-xs text-[#63777d]">Page {page} of {lastPage}</span>
          <button type="button" disabled={page >= lastPage} onClick={() => loadGroups(page + 1, search)} className="rounded-full px-3 py-2 text-sm font-bold text-[#0B5A9C] disabled:opacity-40">Next</button>
        </nav>
      )}
    </div>
  );
}
