"use client";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { mapsUrl, render, toExportPlaces } from "@/lib/export";
import type { SharedView as View } from "@/lib/server-data";
import { coverPhoto, primaryTag } from "@/lib/types";
import { fmtDate, Kicker, RatingBadge, TagChip, Wordmark } from "./ui";

const MapCanvas = dynamic(() => import("./map/MapCanvas"), { ssr: false });

export default function SharedView({ token, view }: { token: string; view: View }) {
  const tagsById = useMemo(() => new Map(view.tags.map((t) => [t.id, t])), [view.tags]);
  const [selected, setSelected] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [fly, setFly] = useState<{ lat: number; lng: number; nonce: number } | null>(null);

  const places = tagFilter ? view.places.filter((p) => p.tag_ids.includes(tagFilter)) : view.places;
  const photo = (id: string) => `/s/${token}/photo/${id}?size=thumb`;

  const downloadMd = () => {
    const md = render("md", toExportPlaces(places, tagsById, { includeNotes: view.link.include_notes }), {
      title: view.link.title ?? "Shared places",
      includeNotes: view.link.include_notes,
      ratingStyle: view.ratingStyle,
      groupBy: "tag",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    a.download = "places.md";
    a.click();
  };

  return (
    <main className="grid h-dvh grid-rows-[45dvh_1fr] md:grid-cols-[minmax(360px,440px)_1fr] md:grid-rows-1">
      <section className="relative order-1 md:order-2">
        <MapCanvas
          places={places}
          tagsById={tagsById}
          selectedId={selected}
          flyTo={fly}
          fitTo={view.places}
          readOnly
          onSelect={(id) => {
            setSelected(id);
            if (id) document.getElementById(`p-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
          }}
        />
      </section>

      <section className="order-2 overflow-y-auto border-t-[1.5px] border-ink bg-paper md:order-1 md:border-r-[1.5px] md:border-t-0">
        <header className="sticky top-0 z-10 border-b border-rule bg-paper px-5 pb-4 pt-5">
          <Kicker>Shared via <Wordmark className="!text-[15px] normal-case tracking-normal" /></Kicker>
          <h1 className="mt-2 font-display text-[34px] leading-none tracking-[-0.02em]">{view.link.title ?? "Some places"}</h1>
          <p className="kicker mt-2">{view.places.length} places</p>
          {view.tags.length > 1 && (
            <div className="-mx-5 mt-3 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none]">
              {view.tags.map((t) => (
                <TagChip key={t.id} tag={t} small active={tagFilter === t.id} onClick={() => setTagFilter(tagFilter === t.id ? null : t.id)} />
              ))}
            </div>
          )}
        </header>

        <ol className="divide-y divide-rule">
          {places.map((p, i) => {
            const tag = primaryTag(p, tagsById);
            const cover = coverPhoto(p);
            return (
              <li
                key={p.id}
                id={`p-${p.id}`}
                className={`px-5 py-4 transition-colors ${selected === p.id ? "bg-paper-2" : ""}`}
                onClick={() => {
                  setSelected(p.id);
                  setFly({ lat: p.lat, lng: p.lng, nonce: Date.now() });
                }}
              >
                <div className="flex gap-3">
                  <span className="kicker w-6 shrink-0 pt-1.5 text-right">{String(i + 1).padStart(2, "0")}</span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-start gap-3">
                      <h2 className="flex-1 font-display text-[22px] leading-tight">{p.name}</h2>
                      {cover && (
                        <img src={photo(cover.id)} alt="" className="size-16 shrink-0 rotate-2 border-[1.5px] border-ink bg-[#FFFDF8] object-cover p-0.5" loading="lazy" />
                      )}
                    </div>
                    {p.address && <p className="font-mono text-[11px] uppercase tracking-wide text-ink-2">{p.address}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      {p.rating ? <RatingBadge rating={p.rating} style={view.ratingStyle} /> : null}
                      {tag && <TagChip tag={tag} small />}
                      <span className="kicker">{p.status === "visited" ? (p.visit_dates[0] ? `Visited ${fmtDate(p.visit_dates[0])}` : "Been there") : "On the list"}</span>
                    </div>
                    {p.note && <p className="font-display text-[16px] italic leading-snug">“{p.note}”</p>}
                    <a href={mapsUrl(p)} target="_blank" rel="noreferrer" className="btn-ghost !text-xs" onClick={(e) => e.stopPropagation()}>
                      Open in Maps ↗
                    </a>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <footer className="flex items-center justify-between border-t border-rule px-5 py-4">
          <button type="button" className="btn-secondary !text-xs" onClick={downloadMd}>Download as Markdown</button>
          <span className="kicker">Read-only</span>
        </footer>
      </section>
    </main>
  );
}
