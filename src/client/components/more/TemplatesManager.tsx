import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';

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
    showToast('Template saved');
    await refreshBootstrap();
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this template?')) return;
    await apiFetch(`/api/templates/${id}`, { method: 'DELETE' });
    await refreshBootstrap();
  };

  return (
    <div className="space-y-8">
      <form onSubmit={handleCreate} className="space-y-3 border-t border-[var(--border)] hc-border pt-6">
        <h2>New template</h2>
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Template name"
          className="field"
        />
        <textarea
          rows={4}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Markdown body"
          className="field font-mono text-xs"
        />
        <button type="submit" className="btn-primary">
          Save template
        </button>
      </form>

      <div className="divide-y divide-[var(--border)] border-t border-[var(--border)] hc-border">
        {templates.map((tpl) => (
          <section key={tpl.id} className="py-5 space-y-2.5">
            <div className="flex items-baseline justify-between gap-4">
              <h2>{tpl.name}</h2>
              <button
                type="button"
                onClick={() => handleDelete(tpl.id)}
                className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer"
              >
                Delete
              </button>
            </div>
            <pre className="text-sm text-[var(--ink-secondary)] whitespace-pre-wrap font-sans max-w-[68ch]">
              {tpl.bodyMarkdown}
            </pre>
          </section>
        ))}
      </div>
    </div>
  );
}
