import React, { useState } from 'react';
import { ACTIVITY_ICON_NAMES } from '@shared/defaults';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';
import { DynamicIcon } from '../Icon';

export function ActivitiesManager() {
  const { activityGroups, activities, refreshBootstrap, showToast } = useApp();
  const [groupName, setGroupName] = useState('');
  const [actName, setActName] = useState('');
  const [actGroupId, setActGroupId] = useState(activityGroups[0]?.id || '');
  const [actIcon, setActIcon] = useState('target');
  const [showIcons, setShowIcons] = useState(false);

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    await apiFetch('/api/activity-groups', {
      method: 'POST',
      body: JSON.stringify({ name: groupName.trim() }),
    });
    setGroupName('');
    showToast('Group added');
    await refreshBootstrap();
  };

  const handleAddActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    const gid = actGroupId || activityGroups[0]?.id;
    if (!actName.trim() || !gid) return;
    await apiFetch('/api/activities', {
      method: 'POST',
      body: JSON.stringify({ groupId: gid, name: actName.trim(), icon: actIcon }),
    });
    setActName('');
    showToast('Activity added');
    await refreshBootstrap();
  };

  const handleArchiveActivity = async (id: string, archived: boolean) => {
    await apiFetch(`/api/activities/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ archived }),
    });
    await refreshBootstrap();
  };

  const handleDeleteActivity = async (id: string) => {
    if (!window.confirm('Delete this activity?')) return;
    await apiFetch(`/api/activities/${id}`, { method: 'DELETE' });
    await refreshBootstrap();
  };

  const handleDeleteGroup = async (id: string) => {
    if (!window.confirm('Delete this group and its activities?')) return;
    await apiFetch(`/api/activity-groups/${id}`, { method: 'DELETE' });
    await refreshBootstrap();
  };

  return (
    <div className="space-y-8">
      <div className="space-y-6 border-t border-[var(--border)] hc-border pt-6">
        <form onSubmit={handleAddGroup} className="space-y-3">
          <h2>New group</h2>
          <div className="flex gap-2 max-w-md">
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="Group name"
              required
              className="field flex-1"
            />
            <button type="submit" className="btn-primary shrink-0">
              Add
            </button>
          </div>
        </form>

        <form onSubmit={handleAddActivity} className="space-y-3 border-t border-[var(--border)] pt-6">
          <h2>New activity</h2>
          <div className="grid sm:grid-cols-[1fr_200px_auto] gap-2">
            <input
              type="text"
              value={actName}
              onChange={(e) => setActName(e.target.value)}
              placeholder="Activity name"
              required
              className="field"
            />
            <select
              aria-label="Activity group"
              value={actGroupId || activityGroups[0]?.id || ''}
              onChange={(e) => setActGroupId(e.target.value)}
              className="field"
            >
              {activityGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button type="submit" className="btn-primary shrink-0">
              Add
            </button>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShowIcons((v) => !v)}
              className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
            >
              {showIcons ? 'Hide icon picker' : `Icon: ${actIcon}`}
            </button>
            {showIcons && (
              <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto pt-1 border-t border-[var(--border)]">
                {ACTIVITY_ICON_NAMES.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    onClick={() => setActIcon(ic)}
                    title={ic}
                    aria-label={ic}
                    className={`p-1.5 rounded-[4px] cursor-pointer ${
                      actIcon === ic
                        ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)]'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <DynamicIcon name={ic} className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Groups & Activities */}
      <div className="space-y-6">
        {activityGroups.map((g) => {
          const groupActs = activities.filter((a) => a.groupId === g.id);
          return (
            <section key={g.id} className="border-t border-[var(--border)] hc-border pt-5 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h2>{g.name}</h2>
                  <span className="meta">{groupActs.length}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteGroup(g.id)}
                  className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer"
                >
                  Delete group
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {groupActs.map((a) => (
                  <div
                    key={a.id}
                    className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-[4px] border text-xs ${
                      a.archivedAt
                        ? 'opacity-55 border-dashed border-[var(--border)]'
                        : 'border-[var(--border)] bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span className="font-medium text-[var(--ink)]">{a.name}</span>
                    <button
                      type="button"
                      onClick={() => handleArchiveActivity(a.id, !a.archivedAt)}
                      className="text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      {a.archivedAt ? 'Restore' : 'Archive'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteActivity(a.id)}
                      aria-label={`Delete ${a.name}`}
                      className="text-[var(--ink-secondary)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
