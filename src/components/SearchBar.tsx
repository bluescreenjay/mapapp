"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GeoResult } from "@/app/api/geocode/route";
import { camera } from "@/lib/map/camera";
import { useStore, useTagsById } from "@/lib/store";
import { primaryTag, type Place } from "@/lib/types";
import { Wordmark } from "./ui";

interface Props {
  onPickPlace: (p: Place) => void;
  onPickResult: (r: GeoResult) => void;
}

export default function SearchBar({ onPickPlace, onPickResult }: Props) {
  const places = useStore((s) => s.places);
  const tagsById = useTagsById();
  const [q, setQ] = useState("");
  const [focused, setFocused] = useState(false);
  const [results, setResults] = useState<GeoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const mine = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 1) return [];
    return places
      .filter((p) => `${p.name} ${p.address ?? ""}`.toLowerCase().includes(t))
      .slice(0, 4);
  }, [q, places]);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) {
      setResults([]);
      return;
    }
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/geocode?q=${encodeURIComponent(t)}&lat=${camera.lat}&lng=${camera.lng}`,
          { signal: ctl.signal },
        );
        const json = await res.json();
        setResults(json.results ?? []);
        setActive(0);
      } catch {
        /* aborted */
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [q]);

  const items: ({ kind: "mine"; place: Place } | { kind: "geo"; r: GeoResult })[] = [
    ...mine.map((place) => ({ kind: "mine" as const, place })),
    ...results.map((r) => ({ kind: "geo" as const, r })),
  ];

  const choose = (i: number) => {
    const it = items[i];
    if (!it) return;
    if (it.kind === "mine") onPickPlace(it.place);
    else onPickResult(it.r);
    setQ("");
    setResults([]);
    inputRef.current?.blur();
  };

  const showList = focused && q.trim().length > 0;

  return (
    <div className="relative w-full md:w-[380px]">
      <div className="card flex h-12 items-center gap-2 !rounded-full px-4 focus-within:!border-accent">
        {!focused && !q ? (
          <button type="button" onClick={() => inputRef.current?.focus()} className="flex flex-1 items-center gap-3 text-left">
            <Wordmark />
            <span className="truncate text-sm text-ink-2">Where&apos;ve you been?</span>
          </button>
        ) : (
          <span aria-hidden className="text-ink-2">⌕</span>
        )}
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === "Enter") { e.preventDefault(); choose(active); }
            if (e.key === "Escape") { setQ(""); inputRef.current?.blur(); }
          }}
          placeholder="Where've you been?"
          className={`min-w-0 flex-1 bg-transparent text-[15px] outline-none focus-visible:outline-none placeholder:text-ink-2/70 ${!focused && !q ? "absolute size-0 opacity-0" : ""}`}
          role="combobox"
          aria-expanded={showList}
          aria-controls="search-results"
          aria-label="Search places"
        />
        {loading && <span className="kicker animate-pulse">…</span>}
      </div>

      {showList && (
        <ul id="search-results" role="listbox" className="card anim-panel absolute inset-x-0 top-14 z-30 max-h-[60dvh] overflow-auto p-1.5">
          {mine.length > 0 && <li className="kicker px-2.5 pb-1 pt-1.5">Your spots</li>}
          {items.map((it, i) => {
            const key = it.kind === "mine" ? it.place.id : it.r.id + i;
            const first = it.kind === "geo" && i === mine.length;
            const tag = it.kind === "mine" ? primaryTag(it.place, tagsById) : undefined;
            return (
              <li key={key} role="option" aria-selected={i === active}>
                {first && <div className="kicker px-2.5 pb-1 pt-2.5">Out in the world</div>}
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                  onMouseEnter={() => setActive(i)}
                  className={`flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-left ${i === active ? "bg-paper-2" : ""}`}
                >
                  <span
                    className="grid size-8 shrink-0 place-items-center rounded-[9px] border-[1.5px] border-ink text-sm"
                    style={{ background: it.kind === "mine" ? tag?.color ?? "var(--paper-2)" : "var(--paper)" }}
                  >
                    {it.kind === "mine" ? tag?.icon ?? "•" : "⌖"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium">
                      {it.kind === "mine" ? it.place.name : it.r.name}
                    </span>
                    <span className="block truncate text-xs text-ink-2">
                      {it.kind === "mine"
                        ? it.place.status === "visited" ? "Been there" : "On the list"
                        : [it.r.category, it.r.address].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {!loading && items.length === 0 && q.trim().length >= 2 && (
            <li className="px-3 py-4 text-sm text-ink-2">
              Nothing. Try a street, or long-press the map to drop a pin.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
