import React from 'react';
import { UsersRound } from 'lucide-react';

export default function CommunityHeader({ eyebrow = 'CivicPulse Communities', title, description, action }) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex items-start gap-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#38C6DC] to-[#0B5A9C] text-white shadow-md">
          <UsersRound className="h-6 w-6" aria-hidden="true" />
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#1B8FC0]">{eyebrow}</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#0B5A9C] sm:text-3xl">{title}</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5F5F5F]">{description}</p>
        </div>
      </div>
      {action}
    </header>
  );
}
