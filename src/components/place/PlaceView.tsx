"use client";
import { useState } from "react";
import { addVisit, deletePlace, deleteVisit, fetchPlace, setStatus } from "@/lib/data";
import { isoDate } from "@/lib/filter";
import { useStore, useTagsById } from "@/lib/store";
import { primaryTag, type Place } from "@/lib/types";
import Panel from "../Panel";
import { fmtDate, Kicker, RatingBadge, TagChip } from "../ui";
import EnrichmentSection from "./EnrichmentSection";
import { PhotoView } from "./PhotoStrip";

export default function PlaceView({ place }: { place: Place }) {
  const tagsById = useTagsById();
  const profile = useStore((s) => s.profile);
  const { open, close, upsertPlace, removePlace, toast, setFilter } = useStore.getState();
  const [logDate, setLogDate] = useState<string | null>(null);
  const [showVisits, setShowVisits] = useState(false);
  const tag = primaryTag(place, tagsById);

  const refresh = async () => upsertPlace(await fetchPlace(place.id));

  const markStatus = async (status: Place["status"]) => {
    upsertPlace({ ...place, status });
    try {
      await setStatus(place.id, status);
    } catch (e) {
      upsertPlace(place);
      toast((e as Error).message);
    }
  };

  const logVisit = async (date: string) => {
    try {
      await addVisit(place.id, date);
      await refresh();
      setLogDate(null);
      if (place.visit_dates.length) toast("Back again? Respect.");
      else if (place.rating == null) toast("Been there. Noted.", { label: "Rate it", run: () => open("edit", place.id) });
      else toast("Been there. Noted.");
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const removeVisit = async (date: string) => {
    try {
      await deleteVisit(place.id, date);
      await refresh();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const onDelete = () => {
    if (!confirm(`Unpin ${place.name}? It'll be like it never happened.`)) return;
    removePlace(place.id);
    close();
    let undone = false;
    const timer = setTimeout(async () => {
      if (undone) return;
      try {
        await deletePlace(place);
      } catch (e) {
        upsertPlace(place);
        toast(`Couldn't delete: ${(e as Error).message}`);
      }
    }, 5000);
    toast("Gone.", {
      label: "Undo?",
      run: () => {
        undone = true;
        clearTimeout(timer);
        upsertPlace(place);
        open("place", place.id);
      },
    }, 5000);
  };

  const share = async () => {
    const text = `${place.name}${place.address ? ` — ${place.address}` : ""}`;
    try {
      if (navigator.share) await navigator.share({ title: place.name, text, url: googleMaps(place) });
      else {
        await navigator.clipboard.writeText(`${text}\n${googleMaps(place)}`);
        toast("Copied. Go spread the word.");
      }
    } catch {
      /* share sheet cancelled */
    }
  };

  const lastVisit = place.visit_dates[0];

  return (
    <Panel
      kicker={
        <Kicker>
          {tag ? `${tag.icon ?? ""} ${tag.name}` : "Unfiled"} · {place.status === "visited" ? "Been there" : "On the list"}
        </Kicker>
      }
      title={place.name}
      onClose={close}
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" onClick={() => open("edit", place.id)}>Edit</button>
          <a className="btn-secondary" href={googleMaps(place, true)} target="_blank" rel="noreferrer">Directions ↗</a>
          <button type="button" className="btn-secondary" onClick={share}>Share</button>
          <div className="flex-1" />
          <button type="button" className="btn-ghost" onClick={onDelete}>Unpin</button>
        </div>
      }
    >
      <div className="space-y-5">
        {place.address && <p className="font-mono text-xs uppercase tracking-wide text-ink-2">{place.address}</p>}

        <PhotoView photos={place.photos} />

        <div className="flex flex-wrap items-center gap-3">
          <RatingBadge rating={place.rating} style={profile?.rating_style ?? "stars"} />
        </div>

        {place.tag_ids.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {place.tag_ids.map((id) => {
              const t = tagsById.get(id);
              return t ? <TagChip key={id} tag={t} small onClick={() => { setFilter({ tags: [id] }); open("list"); }} /> : null;
            })}
          </div>
        )}

        {place.note && (
          <blockquote className="relative border-l-[3px] border-accent pl-4 font-display text-[19px] italic leading-snug">
            {place.note}
          </blockquote>
        )}

        <EnrichmentSection key={place.id} place={place} />

        <div className="rule" />

        <section className="space-y-2">
          <Kicker>Visits</Kicker>
          {lastVisit ? (
            <button type="button" className="text-left text-sm" onClick={() => setShowVisits((v) => !v)}>
              Last there <strong>{fmtDate(lastVisit)}</strong>
              {place.visit_dates.length > 1 && <span className="text-ink-2"> · {place.visit_dates.length} visits ▾</span>}
            </button>
          ) : (
            <p className="text-sm text-ink-2">Not yet. The suspense!</p>
          )}
          {showVisits && (
            <ul className="space-y-1">
              {place.visit_dates.map((d) => (
                <li key={d} className="flex items-center justify-between font-mono text-xs">
                  {fmtDate(d)}
                  <button type="button" className="btn-ghost !text-xs" onClick={() => removeVisit(d)}>remove</button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {logDate == null ? (
              <button type="button" className="chip" onClick={() => setLogDate(isoDate(new Date()))}>
                {place.visit_dates.length ? "＋ Log another visit" : "✓ Mark visited"}
              </button>
            ) : (
              <>
                <input type="date" value={logDate} max={isoDate(new Date())} onChange={(e) => setLogDate(e.target.value)}
                  className="field !w-auto !py-1 !text-sm" />
                <button type="button" className="chip chip-on" onClick={() => logVisit(logDate)}>Log it</button>
                <button type="button" className="btn-ghost" onClick={() => setLogDate(null)}>cancel</button>
              </>
            )}
            {place.status === "visited" ? (
              <button type="button" className="chip" onClick={() => markStatus("want_to_go")}>🔖 Want to go back</button>
            ) : place.visit_dates.length > 0 ? (
              <button type="button" className="chip" onClick={() => markStatus("visited")}>✓ Back to “been there”</button>
            ) : null}
          </div>
        </section>

        <p className="kicker pt-2">
          {place.lat.toFixed(5)}, {place.lng.toFixed(5)} · added {fmtDate(place.created_at.slice(0, 10))}
        </p>
      </div>
    </Panel>
  );
}

function googleMaps(p: Place, directions = false): string {
  const u = new URL(directions ? "https://www.google.com/maps/dir/" : "https://www.google.com/maps/search/");
  u.searchParams.set("api", "1");
  if (directions) u.searchParams.set("destination", `${p.lat},${p.lng}`);
  else u.searchParams.set("query", `${p.lat},${p.lng}`);
  if (p.google_place_id) u.searchParams.set(directions ? "destination_place_id" : "query_place_id", p.google_place_id);
  return u.toString();
}

