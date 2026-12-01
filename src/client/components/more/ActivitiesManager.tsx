import React, { useState } from 'react';
import { Plus, Archive, Trash2, RotateCcw } from 'lucide-react';
import { ACTIVITY_ICON_NAMES } from '@shared/defaults';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';
import { DynamicIcon } from '../Icon';

export function ActivitiesManager() {
  const { activityGroups, activities, refreshBootstrap, showToast } = useApp();
  const [groupName, setGroupName] = useState('');
  const [actName, setActName] = useState('');
  const [actGroupId, setActGroupId] = useState(activityGroups[0]?.id || '');
  const [actIcon, setActIcon] = useState('sparkles');

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    await apiFetch('/api/activity-groups', {
      method: 'POST',
      body: JSON.stringify({ name: groupName.trim() }),
    });
    setGroupName('');
    showToast('Activity group added');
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
    showToast('Activity created');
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
    if (!window.confirm('Delete this activity group and all activities inside it?')) return;
    await apiFetch(`/api/activity-groups/${id}`, { method: 'DELETE' });
    await refreshBootstrap();
  };

  return (
    <div className="space-y-5">
      <div className="grid sm:grid-cols-2 gap-4">
        <form
          onSubmit={handleAddGroup}
          className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
        >
          <h3 className="font-bold text-sm">New Activity Group</h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="e.g., Self-Care, Side Projects"
              required
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
            <button type="submit" className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </form>

        <form
          onSubmit={handleAddActivity}
          className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
        >
          <h3 className="font-bold text-sm">New Activity</h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={actName}
              onChange={(e) => setActName(e.target.value)}
              placeholder="Activity name"
              required
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            />
            <select
              value={actGroupId || activityGroups[0]?.id || ''}
              onChange={(e) => setActGroupId(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              {activityGroups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button type="submit" className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer">
              Add
            </button>
          </div>
          <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto pt-1">
            {ACTIVITY_ICON_NAMES.map((ic) => (
              <button
                key={ic}
                type="button"
                onClick={() => setActIcon(ic)}
                title={ic}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  actIcon === ic ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <DynamicIcon name={ic} className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        </form>
      </div>

      {/* Groups & Activities */}
      <div className="space-y-3">
        {activityGroups.map((g) => {
          const groupActs = activities.filter((a) => a.groupId === g.id);
          return (
            <div
              key={g.id}
              className="hc-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <h4 className="font-bold text-sm">
                  {g.name} <span className="text-xs font-normal text-slate-400">({groupActs.length})</span>
                </h4>
                <button
                  type="button"
                  onClick={() => handleDeleteGroup(g.id)}
                  className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {groupActs.map((a) => (
                  <div
                    key={a.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium ${
                      a.archivedAt
                        ? 'opacity-50 border-dashed border-slate-300 dark:border-slate-700'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60'
                    }`}
                  >
                    <DynamicIcon name={a.icon} className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{a.name}</span>
                    <button
                      type="button"
                      onClick={() => handleArchiveActivity(a.id, !a.archivedAt)}
                      title={a.archivedAt ? 'Restore' : 'Archive'}
                      className="ml-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {a.archivedAt ? <RotateCcw className="w-3 h-3" /> : <Archive className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteActivity(a.id)}
                      title="Delete"
                      className="text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
