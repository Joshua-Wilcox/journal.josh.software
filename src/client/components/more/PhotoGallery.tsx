import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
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

  if (loading) return <p className="text-sm text-[var(--ink-secondary)] py-6">Loading…</p>;

  if (photos.length === 0) {
    return (
      <p className="text-sm text-[var(--ink-secondary)] border-t border-[var(--border)] pt-6">
        No photos yet.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {photos.map((photo) => (
          <button
            key={photo.id}
            type="button"
            onClick={() => setSelected(photo)}
            className="relative aspect-square rounded-[4px] overflow-hidden border border-[var(--border)] cursor-pointer"
          >
            <img
              src={photo.url}
              alt={photo.filename}
              loading="lazy"
              className="w-full h-full object-cover"
            />
            <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-[2px] bg-black/75 text-white font-mono text-xs">
              {photo.entryDate}
            </span>
          </button>
        ))}
      </div>

      {selected && (
        <div
          onClick={() => setSelected(null)}
          className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-6 gap-4"
        >
          <div className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => openLinkedEntry(selected.entryId)}
              className="btn-secondary bg-white text-[#111111] border-white text-xs"
            >
              Open entry ({selected.entryDate})
            </button>
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label="Close"
              className="p-2 rounded-[4px] bg-white/15 text-white hover:bg-white/25 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <img
            src={selected.url}
            alt={selected.filename}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[80vh] rounded-[4px] object-contain"
          />
        </div>
      )}
    </div>
  );
}
