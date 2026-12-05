import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, UsersRound } from 'lucide-react';

export default function CommunityGroupCard({ group, onJoin, joining = false }) {
  return (
    <article className="flex h-full flex-col rounded-3xl border border-[#cfe9f0] bg-white/90 p-5 shadow-[0_10px_30px_-14px_rgba(11,90,156,0.25)]">
      <div className="flex items-start justify-between gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#E6F5F8] text-[#1B8FC0]">
          <UsersRound className="h-5 w-5" aria-hidden="true" />
        </div>
        {group.is_member && (
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
            Joined
          </span>
        )}
      </div>
      <h2 className="mt-4 text-lg font-extrabold text-[#0B5A9C]">{group.name}</h2>
      <p className="mt-2 flex-1 whitespace-pre-line text-sm leading-6 text-[#5F5F5F]">{group.description || 'A place for county residents to connect.'}</p>
      {Number.isFinite(group.member_count) && (
        <p className="mt-4 text-xs font-semibold text-[#63777d]">
          {group.member_count} {group.member_count === 1 ? 'member' : 'members'}
        </p>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Link
          to={`/communities/${group.id}`}
          className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#E6F5F8] px-4 py-2 text-sm font-bold text-[#0B5A9C] transition hover:bg-[#d8f0f5]"
        >
          View group <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        {!group.is_member && (
          <button
            type="button"
            onClick={() => onJoin(group.id)}
            disabled={joining}
            className="min-h-10 rounded-full bg-gradient-to-br from-[#38C6DC] to-[#0B5A9C] px-4 py-2 text-sm font-bold text-white transition hover:brightness-105 disabled:cursor-wait disabled:opacity-60"
          >
            {joining ? 'Joining…' : 'Join group'}
          </button>
        )}
      </div>
    </article>
  );
}
