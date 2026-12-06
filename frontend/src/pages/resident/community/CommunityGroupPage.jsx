import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, UsersRound } from 'lucide-react';
import CommunityHeader from '../../../components/community/CommunityHeader';
import PublicationCard from '../../../components/community/PublicationCard';
import PublicationForm from '../../../components/community/PublicationForm';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { communityService } from '../../../services/communityService';

const PER_PAGE = 10;

export default function CommunityGroupPage() {
  const { groupId } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const [group, setGroup] = useState(null);
  const [publications, setPublications] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [feedLoading, setFeedLoading] = useState(false);
  const [error, setError] = useState(null);
  const [feedError, setFeedError] = useState(null);
  const [membershipBusy, setMembershipBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const loadPublications = useCallback(async (nextPage = 1) => {
    setFeedLoading(true);
    setFeedError(null);
    try {
      const result = await communityService.listGroupPublications(groupId, { page: nextPage, per_page: PER_PAGE });
      setPublications(result.items || []);
      setPage(result.page);
      setTotal(result.total);
    } catch (loadError) {
      setFeedError(loadError);
      setPublications([]);
    } finally {
      setFeedLoading(false);
    }
  }, [groupId]);

  const loadGroup = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await communityService.getGroup(groupId);
      setGroup(result);
      if (result.is_member) await loadPublications(1);
      else { setPublications([]); setTotal(0); }
    } catch (loadError) {
      setError(loadError);
    } finally {
      setLoading(false);
    }
  }, [groupId, loadPublications]);

  useEffect(() => { loadGroup(); }, [loadGroup]);

  const toggleMembership = async () => {
    if (!group) return;
    setMembershipBusy(true);
    try {
      const result = group.is_member
        ? await communityService.leaveGroup(group.id)
        : await communityService.joinGroup(group.id);
      const isMember = result?.is_member ?? !group.is_member;
      setGroup((current) => current ? {
        ...current,
        is_member: isMember,
        member_count: Math.max(0, (current.member_count || 0) + (isMember ? 1 : -1)),
      } : current);
      toast.success(isMember ? 'You joined the group.' : 'You left the group.');
      if (isMember) await loadPublications(1);
      else { setPublications([]); setTotal(0); }
    } catch (membershipError) {
      toast.error(`Could not update group membership: ${membershipError.message}`);
    } finally {
      setMembershipBusy(false);
    }
  };

  const createPublication = async (data) => {
    setPublishing(true);
    try {
      await communityService.createGroupPublication(groupId, data);
      toast.success('Your publication was shared with the group.');
      await loadPublications(1);
      return true;
    } catch (publishError) {
      toast.error(`Could not publish your post: ${publishError.message}`);
      return false;
    } finally {
      setPublishing(false);
    }
  };

  if (loading) return <div role="status" className="rounded-3xl border border-[#cfe9f0] bg-white/80 p-8 text-center text-sm text-[#63777d]">Loading group…</div>;
  if (error) return (
    <div role="alert" className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
      <p className="font-bold">{error.code === 'county_profile_required' ? 'Complete your county profile to access community groups.' : (error.message || 'This group could not be opened.')}</p>
      <div className="mt-4 flex gap-4 text-sm font-bold">
        <Link to="/communities" className="underline">Back to groups</Link>
        {error.code === 'county_profile_required'
          ? <Link to="/profile" className="underline">Complete your profile</Link>
          : <button type="button" onClick={loadGroup} className="underline">Try again</button>}
      </div>
    </div>
  );
  if (!group) return null;

  const isOwner = user?.id === group.creator_id;
  const lastPage = Math.max(1, Math.ceil(total / PER_PAGE));
  const action = group.is_member ? (
    isOwner
      ? <span className="rounded-full bg-[#E6F5F8] px-4 py-2 text-xs font-semibold text-[#63777d]">Group creator</span>
      : <button type="button" onClick={toggleMembership} disabled={membershipBusy} className="min-h-10 rounded-full border border-[#b9dfe8] bg-white px-4 py-2 text-sm font-bold text-[#0B5A9C] disabled:opacity-50">{membershipBusy ? 'Updating…' : 'Leave group'}</button>
  ) : <button type="button" onClick={toggleMembership} disabled={membershipBusy} className="min-h-10 rounded-full bg-gradient-to-br from-[#38C6DC] to-[#0B5A9C] px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{membershipBusy ? 'Joining…' : 'Join group'}</button>;

  return (
    <div className="space-y-6">
      <Link to="/communities" className="inline-flex items-center gap-2 text-sm font-bold text-[#0B5A9C] hover:text-[#1B8FC0]"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> All groups</Link>
      <CommunityHeader eyebrow="County group" title={group.name} description={group.description || 'A county group for residents to connect.'} action={action} />
      <div className="flex flex-wrap items-center gap-2 text-xs text-[#63777d]">
        <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5"><UsersRound className="h-3.5 w-3.5" aria-hidden="true" /> {group.member_count ?? 0} members</span>
        <span>Created {group.created_at ? new Date(group.created_at).toLocaleDateString() : ''}</span>
      </div>

      {!group.is_member ? (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-center">
          <h2 className="text-lg font-extrabold text-amber-900">Join to see the group discussion</h2>
          <p className="mt-2 text-sm text-amber-800">Group publications and comments are visible to active members.</p>
          <button type="button" onClick={toggleMembership} disabled={membershipBusy} className="mt-4 rounded-full bg-[#0B5A9C] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{membershipBusy ? 'Joining…' : 'Join group'}</button>
        </div>
      ) : (
        <>
          <PublicationForm onSubmit={createPublication} submitting={publishing} />
          {feedError && <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">{feedError.message} <button type="button" onClick={() => loadPublications(page)} className="ml-2 font-bold underline">Try again</button></div>}
          {feedLoading && <div role="status" className="rounded-2xl bg-white/80 p-5 text-sm text-[#63777d]">Loading group publications…</div>}
          {!feedLoading && !feedError && publications.length === 0 && <div className="rounded-3xl border border-dashed border-[#b9dfe8] bg-white/60 p-7 text-center text-sm text-[#63777d]">No publications yet. Start the first conversation.</div>}
          {!feedLoading && publications.length > 0 && <div className="space-y-4">{publications.map((publication) => <PublicationCard key={publication.id} publication={publication} />)}</div>}
          {!feedLoading && !feedError && total > PER_PAGE && (
            <nav aria-label="Group publication pages" className="flex items-center justify-between rounded-2xl border border-[#cfe9f0] bg-white/80 px-4 py-3">
              <button type="button" disabled={page <= 1} onClick={() => loadPublications(page - 1)} className="rounded-full px-3 py-2 text-sm font-bold text-[#0B5A9C] disabled:opacity-40">Previous</button>
              <span className="text-xs text-[#63777d]">Page {page} of {lastPage}</span>
              <button type="button" disabled={page >= lastPage} onClick={() => loadPublications(page + 1)} className="rounded-full px-3 py-2 text-sm font-bold text-[#0B5A9C] disabled:opacity-40">Next</button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
