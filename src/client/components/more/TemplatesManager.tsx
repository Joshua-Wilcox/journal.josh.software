import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';
import { DynamicIcon } from '../Icon';

export function TemplatesManager() {
  const { templates, refreshBootstrap, showToast } = useApp();
  const [name, setName] = useState('');
  const [body, setBody] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await apiFetch('/api/templates', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim(), bodyMarkdown: body }),
    });
    setName('');
    setBody('');
    showToast('Writing template saved');
    await refreshBootstrap();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this writing template?')) return;
    await apiFetch(`/api/templates/${id}`, { method: 'DELETE' });
    await refreshBootstrap();
  };

  return (
    <div className="space-y-5">
      <form
        onSubmit={handleCreate}
        className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
      >
        <h3 className="font-bold text-sm">Create Writing Template</h3>
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Template name (e.g., Morning Pages, Therapy Prep)"
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
        />
        <textarea
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Markdown prompts, checklists, or headings..."
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Save Template
        </button>
      </form>

      <div className="grid sm:grid-cols-2 gap-3">
        {templates.map((tpl) => (
          <div
            key={tpl.id}
            className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                <DynamicIcon name={tpl.icon} className="w-4 h-4 text-emerald-500" />
                {tpl.name}
              </div>
              <button
                type="button"
                onClick={() => handleDelete(tpl.id)}
                className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <pre className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap font-sans bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl">
              {tpl.bodyMarkdown}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}
