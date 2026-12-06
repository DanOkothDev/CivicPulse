import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, FileCheck2, MessageCircle } from 'lucide-react';

export default function PublicationCard({ publication }) {
  const claim = publication.content_type === 'claim';
  return (
    <article className="rounded-3xl border border-[#cfe9f0] bg-white/90 p-5 shadow-[0_8px_24px_-16px_rgba(11,90,156,0.35)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${claim ? 'bg-amber-50 text-amber-800' : 'bg-[#E6F5F8] text-[#0B5A9C]'}`}>
          {claim ? <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" /> : <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />}
          {claim ? 'Community claim' : 'Community post'}
        </span>
        <time className="text-xs text-[#63777d]" dateTime={publication.created_at}>
          {publication.created_at ? new Date(publication.created_at).toLocaleDateString() : ''}
        </time>
      </div>
      {publication.title && <h3 className="mt-4 text-lg font-extrabold text-[#0B5A9C]">{publication.title}</h3>}
      <p className="mt-3 whitespace-pre-line text-sm leading-6 text-[#4f6268]">{publication.body}</p>
      {claim && <p className="mt-3 text-xs font-semibold text-amber-800">Resident-submitted claim · not verified by CivicPulse</p>}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#e4f0f3] pt-4">
        <span className="text-xs text-[#63777d]">Shared by {publication.author_name || 'a resident'}</span>
        <Link to={`/communities/publications/${publication.id}`} className="inline-flex items-center gap-1 text-sm font-bold text-[#0B5A9C] hover:text-[#1B8FC0]">
          Open discussion <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
