import React, { useEffect, useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { api } from '../../services/api';
import { useToast } from '../../context/ToastContext';

export default function PublicationForm({ onSubmit, submitting = false }) {
  const toast = useToast();
  const [contentType, setContentType] = useState('post');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [categories, setCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(false);

  useEffect(() => {
    if (contentType !== 'claim' || categories.length) return;
    let active = true;
    setCategoriesLoading(true);
    api.reference.getCategories()
      .then((rows) => {
        if (active) {
          setCategories(Array.isArray(rows) ? rows : []);
          setCategoriesLoading(false);
        }
      })
      .catch((error) => {
        if (active) {
          setCategoriesLoading(false);
          toast.error(`Could not load claim categories: ${error.message}`);
        }
      });
    return () => { active = false; };
  }, [contentType, categories.length]);

  const submit = async (event) => {
    event.preventDefault();
    const trimmedBody = body.trim();
    const trimmedTitle = title.trim();
    if (!trimmedBody || trimmedBody.length > 10000) {
      toast.error('Enter publication content of 1 to 10000 characters.');
      return;
    }
    if (contentType === 'claim' && (!trimmedTitle || !categoryId)) {
      toast.error('Claims need a title and category.');
      return;
    }
    const data = { content_type: contentType, body: trimmedBody };
    if (trimmedTitle) data.title = trimmedTitle;
    if (contentType === 'claim') data.category_id = Number(categoryId);
    const saved = await onSubmit(data);
    if (saved) {
      setContentType('post');
      setTitle('');
      setBody('');
      setCategoryId('');
    }
  };

  return (
    <form onSubmit={submit} className="rounded-3xl border border-[#cfe9f0] bg-white/90 p-5 shadow-sm" aria-label="Create a publication">
      <div className="mb-4 flex items-center gap-2">
        <FilePlus2 className="h-5 w-5 text-[#1B8FC0]" aria-hidden="true" />
        <h2 className="text-lg font-extrabold text-[#0B5A9C]">Start a discussion</h2>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold text-[#40565d]">
          Publication type
          <select value={contentType} onChange={(event) => setContentType(event.target.value)} className="mt-1.5 w-full rounded-xl border border-[#cfe9f0] bg-white px-3 py-2.5 text-sm focus:border-[#1B8FC0] focus:outline-none">
            <option value="post">General post</option>
            <option value="claim">Evidence-based claim</option>
          </select>
        </label>
        {contentType === 'claim' && (
          <label className="text-sm font-semibold text-[#40565d]">
            Category
            <select required value={categoryId} onChange={(event) => setCategoryId(event.target.value)} disabled={categoriesLoading} className="mt-1.5 w-full rounded-xl border border-[#cfe9f0] bg-white px-3 py-2.5 text-sm focus:border-[#1B8FC0] focus:outline-none disabled:opacity-60">
              <option value="">{categoriesLoading ? 'Loading categories…' : 'Choose a category'}</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <label className="mt-4 block text-sm font-semibold text-[#40565d]">
        Title {contentType === 'claim' ? <span aria-hidden="true">*</span> : <span className="font-normal text-[#75878c]">(optional)</span>}
        <input maxLength={180} required={contentType === 'claim'} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Give your publication a clear title" className="mt-1.5 w-full rounded-xl border border-[#cfe9f0] bg-white px-3 py-2.5 text-sm focus:border-[#1B8FC0] focus:outline-none" />
      </label>
      <label className="mt-4 block text-sm font-semibold text-[#40565d]">
        What would you like to share? <span aria-hidden="true">*</span>
        <textarea required maxLength={10000} rows={4} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Share useful details with your group…" className="mt-1.5 w-full resize-y rounded-xl border border-[#cfe9f0] bg-white px-3 py-2.5 text-sm leading-6 focus:border-[#1B8FC0] focus:outline-none" />
      </label>
      {contentType === 'claim' && <p className="mt-2 text-xs leading-5 text-amber-800">Community claims are resident-submitted and are not automatically verified CivicPulse reports.</p>}
      <div className="mt-4 flex justify-end">
        <button type="submit" disabled={submitting || (contentType === 'claim' && categoriesLoading)} className="min-h-11 rounded-full bg-gradient-to-br from-[#38C6DC] to-[#0B5A9C] px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-105 disabled:cursor-wait disabled:opacity-60">
          {submitting ? 'Publishing…' : 'Publish'}
        </button>
      </div>
    </form>
  );
}
