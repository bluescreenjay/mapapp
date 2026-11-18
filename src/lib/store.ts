"use client";
import { create } from "zustand";
import { EMPTY_FILTER, type FilterState } from "./filter";
import type { Draft, Place, Profile, Tag } from "./types";

export type Panel = "none" | "place" | "create" | "edit" | "list" | "export" | "settings";

export interface Toast {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
}

interface State {
  ready: boolean;
  places: Place[];
  tags: Tag[];
  profile: Profile | null;
  filter: FilterState;
  panel: Panel;
  placeId: string | null;
  draft: Draft | null;
  /** id of a pin to "pop" after save */
  poppedId: string | null;
  flyTo: { lat: number; lng: number; zoom?: number; nonce: number } | null;
  toasts: Toast[];

  load(data: { places: Place[]; tags: Tag[]; profile: Profile | null }): void;
  setFilter(patch: Partial<FilterState>): void;
  resetFilter(): void;
  open(panel: Panel, placeId?: string | null): void;
  close(): void;
  setDraft(d: Draft | null): void;
  upsertPlace(p: Place): void;
  removePlace(id: string): void;
  setTags(t: Tag[]): void;
  setProfile(p: Profile): void;
  fly(lat: number, lng: number, zoom?: number): void;
  pop(id: string): void;
  toast(message: string, action?: Toast["action"], ms?: number): void;
  dismissToast(id: number): void;
}

let toastSeq = 0;

export const useStore = create<State>((set, get) => ({
  ready: false,
  places: [],
  tags: [],
  profile: null,
  filter: EMPTY_FILTER,
  panel: "none",
  placeId: null,
  draft: null,
  poppedId: null,
  flyTo: null,
  toasts: [],

  load: ({ places, tags, profile }) => set({ places, tags, profile, ready: true }),
  setFilter: (patch) => set({ filter: { ...get().filter, ...patch } }),
  resetFilter: () => set({ filter: { ...EMPTY_FILTER, sort: get().filter.sort } }),
  open: (panel, placeId = null) => set({ panel, placeId, ...(panel !== "create" ? { draft: null } : {}) }),
  close: () => set({ panel: "none", placeId: null, draft: null }),
  setDraft: (draft) => set({ draft }),
  upsertPlace: (p) => {
    const places = get().places;
    const i = places.findIndex((x) => x.id === p.id);
    set({ places: i === -1 ? [p, ...places] : places.map((x) => (x.id === p.id ? p : x)) });
  },
  removePlace: (id) => set({ places: get().places.filter((p) => p.id !== id) }),
  setTags: (tags) => set({ tags }),
  setProfile: (profile) => set({ profile }),
  fly: (lat, lng, zoom) => set({ flyTo: { lat, lng, zoom, nonce: Date.now() } }),
  pop: (id) => {
    set({ poppedId: id });
    setTimeout(() => get().poppedId === id && set({ poppedId: null }), 700);
  },
  toast: (message, action, ms = 4000) => {
    const id = ++toastSeq;
    set({ toasts: [...get().toasts, { id, message, action }] });
    setTimeout(() => get().dismissToast(id), ms);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

export function useTagsById(): Map<string, Tag> {
  const tags = useStore((s) => s.tags);
  return new Map(tags.map((t) => [t.id, t]));
}
