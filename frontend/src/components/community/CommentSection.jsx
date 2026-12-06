import React, { useCallback, useEffect, useState } from 'react';
import { MessageCircle, Send, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { communityService } from '../../services/communityService';

export default function CommentSection({ publicationId, canComment = true }) {
  const { user } = useAuth();
  const toast = useToast();
  const [comments, setComments] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const perPage = 20;

  const load = useCallback(async (nextPage = page) => {
    setLoading(true);
    setError('');
    try {
      const result = await communityService.listComments(publicationId, { page: nextPage, per_page: perPage });
      setComments(result.items || []);
      setPage(result.page);
      setTotal(result.total);
    } catch (loadError) {
      setError(loadError.message || 'Could not load this discussion.');
    } finally {
      setLoading(false);
    }
  }, [page, publicationId]);

  useEffect(() => { load(1); }, [publicationId]);

  const submit = async (event) => {
    event.preventDefault();
    const value = body.trim();
    if (!value || value.length > 2000) {
      toast.error('Enter a comment of 1 to 2000 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await communityService.createComment(publicationId, { body: value });
      setBody('');
      toast.success('Your comment was added.');
      await load(1);
    } catch (submitError) {
      toast.error(`Could not add your comment: ${submitError.message}`);
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async (commentId) => {
    setDeletingId(commentId);
    try {
      await communityService.deleteComment(commentId);
      toast.success('Your comment was deleted.');
      await load(page);
    } catch (deleteError) {
      toast.error(`Could not delete your comment: ${deleteError.message}`);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="space-y-5" aria-labelledby="comments-heading">
      <div className="flex items-center gap-2">
        <MessageCircle className="h-5 w-5 text-[#1B8FC0]" aria-hidden="true" />
        <h2 id="comments-heading" className="text-xl font-extrabold text-[#0B5A9C]">Discussion <span className="text-sm font-semibold text-[#63777d]">({total})</span></h2>
      </div>
      {canComment ? (
        <form onSubmit={submit} className="rounded-2xl border border-[#cfe9f0] bg-white/90 p-4">
          <label htmlFor="community-comment" className="sr-only">Write a comment</label>
          <textarea id="community-comment" required maxLength={2000} rows={3} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Add helpful information or ask a question…" className="w-full resize-y rounded-xl border border-[#cfe9f0] bg-white px-3 py-2.5 text-sm leading-6 focus:border-[#1B8FC0] focus:outline-none" />
          <div className="mt-3 flex justify-end">
            <button type="submit" disabled={submitting} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#0B5A9C] px-4 py-2 text-sm font-bold text-white disabled:cursor-wait disabled:opacity-60">
              <Send className="h-4 w-4" aria-hidden="true" /> {submitting ? 'Sending…' : 'Comment'}
            </button>
          </div>
        </form>
      ) : (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Join this group to take part in its discussion.</p>
      )}

      {loading ? <p role="status" className="py-4 text-sm text-[#63777d]">Loading comments…</p> : null}
      {!loading && error && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <p>{error}</p><button type="button" onClick={() => load(page)} className="mt-2 font-bold underline">Try again</button>
        </div>
      )}
      {!loading && !error && comments.length === 0 && <p className="rounded-2xl bg-[#E6F5F8] p-5 text-sm text-[#5F5F5F]">No comments yet. Start the conversation.</p>}
      {!loading && !error && comments.length > 0 && (
        <div className="space-y-3">
          {comments.map((comment) => (
            <article key={comment.id} className="rounded-2xl border border-[#cfe9f0] bg-white/80 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-[#0B5A9C]">{comment.author_name || 'Resident'}</p>
                  <time dateTime={comment.created_at} className="mt-1 block text-xs text-[#75878c]">{comment.created_at ? new Date(comment.created_at).toLocaleString() : ''}</time>
                </div>
                {user?.id === comment.author_id && (
                  <button type="button" aria-label={`Delete comment by ${comment.author_name || 'you'}`} disabled={deletingId === comment.id} onClick={() => remove(comment.id)} className="rounded-lg p-2 text-[#63777d] hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50">
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="mt-3 whitespace-pre-line text-sm leading-6 text-[#4f6268]">{comment.body}</p>
            </article>
          ))}
        </div>
      )}
      {!loading && !error && total > perPage && (
        <div className="flex items-center justify-between">
          <button type="button" disabled={page <= 1} onClick={() => load(page - 1)} className="rounded-full border border-[#cfe9f0] bg-white px-4 py-2 text-sm font-bold text-[#0B5A9C] disabled:opacity-40">Previous</button>
          <span className="text-xs text-[#63777d]">Page {page} of {Math.ceil(total / perPage)}</span>
          <button type="button" disabled={page >= Math.ceil(total / perPage)} onClick={() => load(page + 1)} className="rounded-full border border-[#cfe9f0] bg-white px-4 py-2 text-sm font-bold text-[#0B5A9C] disabled:opacity-40">Next</button>
        </div>
      )}
    </section>
  );
}
