"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GeoResult } from "@/app/api/geocode/route";
import { loadAll } from "@/lib/data";
import { activeFilterCount, applyFilter, filterToParams, paramsToFilter } from "@/lib/filter";
import { distanceMeters } from "@/lib/map/camera";
import { useStore } from "@/lib/store";
import type { Draft, Place } from "@/lib/types";
import ExportPanel from "./ExportPanel";
import FilterBar from "./FilterBar";
import ListPanel from "./ListPanel";
import type { MapPick } from "./map/MapCanvas";
import PlaceForm from "./place/PlaceForm";
import PlaceView from "./place/PlaceView";
import SearchBar from "./SearchBar";
import SettingsPanel from "./SettingsPanel";
import Toasts from "./Toasts";

const MapCanvas = dynamic(() => import("./map/MapCanvas"), {
  ssr: false,
  loading: () => <div className="absolute inset-0 animate-pulse bg-paper-2" />,
});

export default function SpottedApp({ userId }: { userId: string }) {
  const s = useStore();
  const [loadError, setLoadError] = useState<string | null>(null);
  const tagsById = useMemo(() => new Map(s.tags.map((t) => [t.id, t])), [s.tags]);

  // ── load + URL → state ──
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    useStore.getState().setFilter(paramsToFilter(params));
    loadAll()
      .then((data) => {
        useStore.getState().load(data);
        const pid = params.get("p");
        const p = pid && data.places.find((x) => x.id === pid);
        if (p) {
          useStore.getState().open("place", p.id);
          useStore.getState().fly(p.lat, p.lng);
        }
      })
      .catch((e) => setLoadError(e.message ?? "Couldn't load your places."));
  }, []);

  // ── state → URL ──
  useEffect(() => {
    if (!s.ready) return;
    const params = filterToParams(s.filter);
    if (s.placeId && (s.panel === "place" || s.panel === "edit")) params.set("p", s.placeId);
    else params.delete("p");
    const qs = params.toString();
    history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
  }, [s.filter, s.placeId, s.panel, s.ready]);

  const filtered = useMemo(() => applyFilter(s.places, s.filter, { tagsById }), [s.places, s.filter, tagsById]);
  const selected = s.placeId ? s.places.find((p) => p.id === s.placeId) : undefined;

  // ── map → draft ──
  const startDraft = useCallback(async (d: Draft, needsReverse: boolean) => {
    const st = useStore.getState();
    const dup = st.places.find(
      (p) => distanceMeters(p, d) < 40 && (needsReverse || p.name.toLowerCase() === d.name.toLowerCase()),
    );
    if (dup && !needsReverse) {
      st.open("place", dup.id);
      st.fly(dup.lat, dup.lng);
      st.toast("You already saved this one.");
      return;
    }
    st.open("create");
    st.setDraft(d);
    st.fly(d.lat, d.lng, 16);
    if (needsReverse) {
      try {
        const res = await fetch(`/api/geocode?reverse=${d.lng},${d.lat}`);
        const r: GeoResult | undefined = (await res.json()).results?.[0];
        const cur = useStore.getState().draft;
        if (r && cur && cur.lat === d.lat && cur.lng === d.lng) {
          useStore.getState().setDraft({ ...cur, name: r.name === "Dropped pin" ? "" : r.name, address: r.address });
        }
      } catch {
        /* keep "Dropped pin" */
      }
    }
  }, []);

  const onPick = useCallback(
    (pick: MapPick) => startDraft({ lat: pick.lat, lng: pick.lng, name: pick.name ?? "", address: null }, !pick.name),
    [startDraft],
  );

  const onPickResult = useCallback(
    (r: GeoResult) => startDraft({ lat: r.lat, lng: r.lng, name: r.name, address: r.address, geocoder_ref: r.id }, false),
    [startDraft],
  );

  const onPickPlace = useCallback((p: Place) => {
    useStore.getState().open("place", p.id);
    useStore.getState().fly(p.lat, p.lng);
  }, []);

  const onSelect = useCallback((id: string | null) => {
    const st = useStore.getState();
    if (id) st.open("place", id);
    else if (st.panel === "place") st.close();
  }, []);

  const onDraftMove = useCallback((lat: number, lng: number) => {
    const d = useStore.getState().draft;
    if (d) useStore.getState().setDraft({ ...d, lat, lng });
  }, []);

  const locate = () => {
    navigator.geolocation?.getCurrentPosition(
      (pos) => s.fly(pos.coords.latitude, pos.coords.longitude, 14),
      () => s.toast("Location's off. Fair enough."),
    );
  };

  const empty = s.ready && s.places.length === 0 && s.panel === "none";
  const fitTo = useRef<Place[] | undefined>(undefined);
  if (s.ready && !fitTo.current) fitTo.current = s.places;

  return (
    <main className="fixed inset-0 overflow-hidden">
      {s.ready && (
        <MapCanvas
          places={filtered}
          tagsById={tagsById}
          selectedId={s.panel === "place" || s.panel === "edit" ? s.placeId : null}
          poppedId={s.poppedId}
          draft={s.panel === "create" ? s.draft : null}
          flyTo={s.flyTo}
          fitTo={fitTo.current}
          bottomInset={typeof window !== "undefined" && window.innerWidth < 768 ? window.innerHeight * 0.5 : 0}
          onSelect={onSelect}
          onPick={onPick}
          onDraftMove={onDraftMove}
        />
      )}

      {/* top: search + filters */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 p-4 pt-[max(1rem,env(safe-area-inset-top))] md:right-[432px]">
        <div className="pointer-events-auto flex flex-col gap-2 md:flex-row md:items-start md:gap-3">
          <SearchBar onPickPlace={onPickPlace} onPickResult={onPickResult} />
          <div className="min-w-0 md:pt-2">
            <FilterBar />
          </div>
        </div>
      </div>

      {/* bottom-left toolbar */}
      <nav
        className={`absolute bottom-4 left-4 z-10 flex items-center gap-2 pb-[env(safe-area-inset-bottom)] ${s.panel !== "none" ? "max-md:hidden" : ""}`}
        aria-label="Tools"
      >
        <button type="button" className="btn-secondary !px-3" onClick={() => s.open("list")}>
          ≡ <span>{activeFilterCount(s.filter) ? `${filtered.length} of ${s.places.length}` : `${s.places.length} spots`}</span>
        </button>
        <button type="button" className="btn-secondary !px-3" onClick={() => s.open("export")} aria-label="Export">⇩</button>
        <button type="button" className="btn-secondary !px-3" onClick={locate} aria-label="Find me">◎</button>
        <button type="button" className="btn-secondary !px-3" onClick={() => s.open("settings")} aria-label="Settings">⚙︎</button>
      </nav>

      {empty && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center p-6">
          <div className="card pointer-events-auto max-w-xs -rotate-1 p-6 text-center">
            <p className="font-display text-3xl italic leading-none">Nowhere yet.</p>
            <p className="mt-1 font-display text-xl italic text-accent">Suspicious.</p>
            <p className="mt-3 text-sm text-ink-2">Search for a place, or long-press (right-click on desktop) the map to drop a pin.</p>
          </div>
        </div>
      )}

      {loadError && (
        <div className="absolute inset-x-4 top-24 z-30 card p-4 text-sm">
          <strong>Couldn&apos;t load your places.</strong> {loadError}
        </div>
      )}

      {/* panels */}
      {s.panel === "place" && selected && <PlaceView key={selected.id} place={selected} />}
      {s.panel === "edit" && selected && <PlaceForm key={`e${selected.id}`} place={selected} userId={userId} />}
      {s.panel === "create" && s.draft && <PlaceForm key="create" draft={s.draft} userId={userId} />}
      {s.panel === "list" && <ListPanel places={filtered} total={s.places.length} />}
      {s.panel === "export" && <ExportPanel count={filtered.length} total={s.places.length} />}
      {s.panel === "settings" && <SettingsPanel />}

      <Toasts />
    </main>
  );
}
