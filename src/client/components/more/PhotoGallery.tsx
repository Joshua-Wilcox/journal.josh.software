import React, { useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import type { Entry, GalleryPhoto } from '@shared/types';
import { apiFetch } from '../../lib/api';

export function PhotoGallery({ onOpenEntry }: { onOpenEntry: (entry: Entry) => void }) {
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<GalleryPhoto | null>(null);

  useEffect(() => {
    apiFetch<{ photos: GalleryPhoto[] }>('/api/gallery')
      .then((res) => setPhotos(res.photos))
      .finally(() => setLoading(false));
  }, []);

  const openLinkedEntry = async (entryId: string) => {
    const { entry } = await apiFetch<{ entry: Entry }>(`/api/entries/${entryId}`);
    setSelected(null);
    onOpenEntry(entry);
  };

  if (loading) return <div className="text-sm text-slate-500 py-8 text-center">Loading photo gallery...</div>;

  if (photos.length === 0) {
    return (
      <div className="hc-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
        Photos attached to your journal entries appear here automatically.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
        {photos.map((photo) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => setSelected(photo)}
            className="group relative aspect-square rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 cursor-pointer"
          >
            <img
              src={photo.url}
              alt={photo.filename}
              loading="lazy"
              className="w-full h-full object-cover group-hover:scale-105 transition"
            />
            <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/60 text-white text-[10px] font-semibold">
              {photo.entryDate}
            </span>
          </button>
        ))}
      </div>

      {selected && (
        <div
          onClick={() => setSelected(null)}
          className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4 gap-4"
        >
          <div className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => openLinkedEntry(selected.entryId)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" /> Show Entry ({selected.entryDate})
            </button>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="p-2 rounded-full bg-white/10 text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <img
            src={selected.url}
            alt={selected.filename}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[80vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
