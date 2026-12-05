import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Trash2 } from 'lucide-react';
import CommentSection from '../../../components/community/CommentSection';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { communityService } from '../../../services/communityService';

export default function CommunityPublicationPage() {
  const { publicationId } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [publication, setPublication] = useState(null);
  const [groupMember, setGroupMember] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await communityService.getPublication(publicationId);
      setPublication(result);
      if (result.group_id != null) {
        const group = await communityService.getGroup(result.group_id);
        setGroupMember(group.is_member);
      } else {
        setGroupMember(true);
      }
    } catch (loadError) {
      setError(loadError);
    } finally {
      setLoading(false);
    }
  }, [publicationId]);

  useEffect(() => { load(); }, [load]);

  const remove = async () => {
    setDeleting(true);
    try {
      await communityService.deletePublication(publication.id);
      toast.success('Your publication was deleted.');
      navigate(publication.group_id ? `/communities/${publication.group_id}` : '/communities');
    } catch (deleteError) {
      toast.error(`Could not delete your publication: ${deleteError.message}`);
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <div role="status" className="rounded-3xl border border-[#cfe9f0] bg-white/80 p-8 text-center text-sm text-[#63777d]">Loading publication…</div>;
  if (error || !publication) return (
    <div role="alert" className="rounded-3xl border border-rose-200 bg-rose-50 p-6 text-rose-900">
      <h1 className="text-lg font-extrabold">Publication unavailable</h1>
      <p className="mt-2 text-sm">{error?.status === 404 ? 'This publication may have been removed or you may not have access to it.' : (error?.message || 'Could not load this publication.')}</p>
      <div className="mt-4 flex gap-4 text-sm font-bold"><Link to="/communities" className="underline">Back to communities</Link>{error?.status !== 404 && <button type="button" onClick={load} className="underline">Try again</button>}</div>
    </div>
  );

  const isClaim = publication.content_type === 'claim';
  const canDelete = user?.id === publication.author_id;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to={publication.group_id ? `/communities/${publication.group_id}` : '/communities'} className="inline-flex items-center gap-2 text-sm font-bold text-[#0B5A9C] hover:text-[#1B8FC0]"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> {publication.group_id ? 'Back to group' : 'Communities'}</Link>
      <article className="rounded-3xl border border-[#cfe9f0] bg-white/90 p-5 shadow-[0_10px_30px_-14px_rgba(11,90,156,0.25)] sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${isClaim ? 'bg-amber-50 text-amber-800' : 'bg-[#E6F5F8] text-[#0B5A9C]'}`}>{isClaim ? 'Community claim' : 'Community post'}</span>
          <time dateTime={publication.created_at} className="text-xs text-[#63777d]">{publication.created_at ? new Date(publication.created_at).toLocaleString() : ''}</time>
        </div>
        {publication.title && <h1 className="mt-5 text-2xl font-extrabold leading-tight text-[#0B5A9C] sm:text-3xl">{publication.title}</h1>}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[#63777d]">
          <span>Shared by <strong className="text-[#40565d]">{publication.author_name || 'a resident'}</strong></span>
          {publication.category && <span className="rounded-full bg-[#E6F5F8] px-2.5 py-1 text-xs font-semibold text-[#0B5A9C]">{publication.category.name}</span>}
        </div>
        <p className="mt-6 whitespace-pre-line text-base leading-7 text-[#40565d]">{publication.body}</p>
        {isClaim && <p className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">This is a community-submitted claim. It has not been verified as a CivicPulse infrastructure report.</p>}
        {canDelete && <div className="mt-6 border-t border-[#e4f0f3] pt-4"><button type="button" onClick={remove} disabled={deleting} className="inline-flex items-center gap-2 rounded-full border border-rose-200 px-4 py-2 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><Trash2 className="h-4 w-4" aria-hidden="true" /> {deleting ? 'Deleting…' : 'Delete publication'}</button></div>}
      </article>
      {publication.group_id != null && !groupMember ? (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">Join the group to view and take part in this discussion. <Link to={`/communities/${publication.group_id}`} className="ml-1 font-bold underline">View group</Link></div>
      ) : <CommentSection publicationId={publication.id} canComment={groupMember} />}
    </div>
  );
}
