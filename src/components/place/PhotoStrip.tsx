"use client";
import { useEffect, useRef, useState } from "react";
import { MAX_PHOTOS, tiltFor, usePhotoUrls } from "@/lib/photos";
import type { Photo } from "@/lib/types";

/** Polaroid strip. In "view" mode it's read-only; in "edit" mode you can add/reorder/delete. */
export function Polaroid({ src, id, big, children, onClick }: {
  src?: string;
  id: string;
  big?: boolean;
  children?: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`relative shrink-0 border-[1.5px] border-ink bg-[#FFFDF8] p-1.5 pb-5 shadow-hard-sm ${big ? "w-44" : "w-24"} ${onClick ? "cursor-pointer" : ""}`}
      style={{ transform: `rotate(${tiltFor(id)}deg)` }}
    >
      <div className={`overflow-hidden bg-paper-2 ${big ? "h-40" : "h-20"}`}>
        {src && <img src={src} alt="" className="size-full object-cover" loading="lazy" />}
      </div>
      {children}
    </div>
  );
}

export function PhotoView({ photos }: { photos: Photo[] }) {
  const urls = usePhotoUrls(photos.map((p) => p.storage_path));
  const [open, setOpen] = useState<number | null>(null);
  if (!photos.length) return null;
  return (
    <>
      <div className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-3 pt-1 [scrollbar-width:none]">
        {photos.map((p, i) => (
          <Polaroid key={p.id} id={p.id} src={urls[p.storage_path]} big={i === 0} onClick={() => setOpen(i)} />
        ))}
      </div>
      {open != null && (
        <Lightbox urls={photos.map((p) => urls[p.storage_path])} index={open} onClose={() => setOpen(null)} onIndex={setOpen} />
      )}
    </>
  );
}

function Lightbox({ urls, index, onClose, onIndex }: {
  urls: (string | undefined)[];
  index: number;
  onClose: () => void;
  onIndex: (i: number) => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onIndex(Math.min(index + 1, urls.length - 1));
      if (e.key === "ArrowLeft") onIndex(Math.max(index - 1, 0));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [index, urls.length, onClose, onIndex]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/85 p-4" onClick={onClose} role="dialog" aria-modal>
      {urls[index] && <img src={urls[index]} alt="" className="max-h-full max-w-full border-4 border-[#FFFDF8]" />}
      <div className="kicker absolute bottom-6 !text-white/70">{index + 1} / {urls.length}</div>
    </div>
  );
}

export interface PendingPhoto {
  key: string;
  file: File;
  preview: string;
  status: "queued" | "uploading" | "error";
  error?: string;
}

/** Editable strip: existing (saved) photos + pending local files. */
export function PhotoEditor({ photos, pending, onAddFiles, onDelete, onMakeCover, onRemovePending, busy }: {
  photos: Photo[];
  pending: PendingPhoto[];
  onAddFiles: (files: File[]) => void;
  onDelete: (p: Photo) => void;
  onMakeCover: (p: Photo) => void;
  onRemovePending: (key: string) => void;
  busy?: boolean;
}) {
  const urls = usePhotoUrls(photos.map((p) => p.thumb_path));
  const input = useRef<HTMLInputElement>(null);
  const count = photos.length + pending.length;

  return (
    <div className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-2 pt-1 [scrollbar-width:none]">
      {photos.map((p, i) => (
        <Polaroid key={p.id} id={p.id} src={urls[p.thumb_path]}>
          <div className="absolute inset-x-1 bottom-0.5 flex justify-between text-[10px]">
            {i === 0 ? <span className="kicker !text-[9px]">cover</span> : (
              <button type="button" className="kicker !text-[9px] underline" onClick={() => onMakeCover(p)}>cover?</button>
            )}
            <button type="button" aria-label="Delete photo" className="font-bold text-ink" onClick={() => onDelete(p)}>×</button>
          </div>
        </Polaroid>
      ))}
      {pending.map((p) => (
        <Polaroid key={p.key} id={p.key} src={p.preview}>
          <div className="absolute inset-x-1 bottom-0.5 flex justify-between text-[10px]">
            <span className={`kicker !text-[9px] ${p.status === "error" ? "!text-accent" : ""}`}>
              {p.status === "uploading" ? "uploading…" : p.status === "error" ? "failed" : "ready"}
            </span>
            {p.status !== "uploading" && (
              <button type="button" aria-label="Remove" className="font-bold" onClick={() => onRemovePending(p.key)}>×</button>
            )}
          </div>
          {p.status === "uploading" && <div className="absolute inset-1.5 bottom-5 animate-pulse bg-paper/60" />}
        </Polaroid>
      ))}
      {count < MAX_PHOTOS && (
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          className="grid h-[118px] w-24 shrink-0 place-items-center rounded-sm border-[1.5px] border-dashed border-ink text-center text-xs text-ink-2 hover:bg-paper-2"
        >
          <span>
            <span className="block text-2xl leading-none">＋</span>
            photo
          </span>
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          onAddFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </div>
  );
}
