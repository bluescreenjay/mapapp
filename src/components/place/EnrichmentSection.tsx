"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { addTagToPlace, fetchEnrichment, fetchPlace, fetchTags, kickEnrichment, requestEnrichmentRefresh, setPlaceEnrich } from "@/lib/data";
import { openStatusLabel } from "@/lib/enrichment/hours";
import { useStore, useTagsById } from "@/lib/store";
import { isEnrichPending, type EnrichmentView, type Place } from "@/lib/types";
import { Kicker } from "../ui";

const POLL_MS = 5000;
const POLL_MAX = 24; // ~2 minutes

/** Google facts + "What people say" (specs/11). Never touches the user's own note/rating. */
export default function EnrichmentSection({ place }: { place: Place }) {
  const profile = useStore((s) => s.profile);
  const tagsById = useTagsById();
  const { upsertPlace, setTags, toast } = useStore.getState();
  const [view, setView] = useState<EnrichmentView | null>(null);
  const [showSources, setShowSources] = useState(false);
  const polls = useRef(0);

  const load = useCallback(async () => {
    try {
      setView(await fetchEnrichment(place.id));
    } catch {
      setView(null);
    }
  }, [place.id]);

  useEffect(() => {
    polls.current = 0;
    void load();
  }, [load]);

  // While a lookup is running, nudge the worker and poll until it lands.
  const pending = isEnrichPending(view);
  const waitingForKeys = view?.job?.last_error === "waiting_for_keys";
  useEffect(() => {
    if (!pending || waitingForKeys || polls.current >= POLL_MAX) return;
    const t = setTimeout(async () => {
      polls.current++;
      if (polls.current % 3 === 1) await kickEnrichment();
      await load();
    }, polls.current === 0 ? 300 : POLL_MS);
    return () => clearTimeout(t);
  }, [pending, waitingForKeys, view, load]);

  if (profile?.enrichment_enabled === false) return null;

  if (place.enrich === false) {
    return (
      <p className="text-xs text-ink-2">
        Lookups are off for this place.{" "}
        <button type="button" className="underline" onClick={async () => {
          await setPlaceEnrich(place.id, true).catch((e) => toast(e.message));
          upsertPlace({ ...place, enrich: true });
          polls.current = 0;
          setTimeout(load, 500);
        }}>Turn on</button>
      </p>
    );
  }

  if (!view) return null;
  const { enrichment: e, signals: s, job } = view;
  const hasPeople = !!e && (e.summary || e.sources.length > 0);

  if (!hasPeople && !s) {
    if (pending && waitingForKeys) return <p className="kicker">Details will show up once lookups are set up.</p>;
    if (pending) return <Skeleton />;
    if (job?.stage === "failed")
      return (
        <p className="text-xs text-ink-2">
          Couldn&apos;t find details. <button type="button" className="underline" onClick={() => refresh()}>Retry</button>
        </p>
      );
    return null; // looked, found nothing: show nothing (spec)
  }

  async function refresh() {
    try {
      const r = await requestEnrichmentRefresh(place.id);
      if (r === "rate_limited") toast("Already fresh. Try again tomorrow.");
      polls.current = 0;
      await load();
    } catch (err) {
      toast((err as Error).message);
    }
  }

  const hide = async () => {
    try {
      await setPlaceEnrich(place.id, false);
      upsertPlace({ ...place, enrich: false });
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const placeTagNames = new Set(place.tag_ids.map((id) => tagsById.get(id)?.name));
  const suggestions = (e?.vibe_tags ?? []).filter((t) => !placeTagNames.has(t));

  const addTag = async (name: string) => {
    try {
      await addTagToPlace(place, name);
      const [p, tags] = await Promise.all([fetchPlace(place.id), fetchTags()]);
      setTags(tags);
      upsertPlace(p);
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const open = s ? openStatusLabel(s.opening_hours, s.utc_offset_min ?? 0, new Date()) : null;
  const closedForGood = s?.business_status === "CLOSED_PERMANENTLY";
  const price = s?.price_level ? "$".repeat(s.price_level) : e?.price_hint ? "$".repeat(e.price_hint) : null;

  return (
    <section className="space-y-3">
      {s && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            {closedForGood ? (
              <span className="font-semibold text-accent">Closed permanently</span>
            ) : (
              open && <span className={open.startsWith("Open") ? "text-[#4F7F52]" : "text-ink-2"}>{open}</span>
            )}
            {price && <span className="font-mono">{price}</span>}
            {s.website_uri && (
              <a href={s.website_uri} target="_blank" rel="noreferrer" className="underline">Website ↗</a>
            )}
          </div>
          {s.rating != null && (
            <p className="kicker">
              Google {s.rating.toFixed(1)}{s.rating_count != null && ` (${s.rating_count.toLocaleString()})`}
              {s.google_maps_uri && <> · <a href={s.google_maps_uri} target="_blank" rel="noreferrer" className="underline">View on Google Maps</a></>}
            </p>
          )}
        </div>
      )}

      {hasPeople && e && (
        <div className="space-y-2">
          <Kicker>What people say</Kicker>
          {e.summary && <p className="text-sm leading-snug">{e.summary}</p>}
          {e.what_to_order.length > 0 && (
            <p className="text-sm"><span className="font-semibold">Order:</span> {e.what_to_order.map((o) => o.item).join(" · ")}</p>
          )}
          {e.tips.map((t) => (
            <p key={t} className="text-sm"><span className="font-semibold">Tip:</span> {t}</p>
          ))}
          {suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {suggestions.map((t) => (
                <button key={t} type="button" className="chip !py-0.5 !text-xs" onClick={() => addTag(t)} title="Add as a tag">
                  ＋ #{t}
                </button>
              ))}
            </div>
          )}
          {e.sources.length > 0 && (
            <div className="text-xs">
              <button type="button" className="text-ink-2" onClick={() => setShowSources((v) => !v)}>
                Sources: {e.sources.slice(0, 2).map((x) => x.publisher).join(" · ")}
                {e.sources.length > 2 && ` · +${e.sources.length - 2}`} {showSources ? "▴" : "▾"}
              </button>
              {showSources && (
                <ul className="mt-2 space-y-2">
                  {e.sources.map((x) => (
                    <li key={x.url}>
                      <a href={x.url} target="_blank" rel="noreferrer" className="font-semibold underline">{x.publisher}</a>
                      <span className="text-ink-2"> · {x.title}</span>
                      <p className="mt-0.5 italic text-ink-2">“{x.quote}”</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex justify-end gap-3 text-xs text-ink-2">
        {pending && <span>Updating…</span>}
        <button type="button" className="underline" onClick={refresh}>↻ Refresh</button>
        <button type="button" className="underline" onClick={hide}>Hide</button>
      </div>
    </section>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2" aria-busy="true">
      <p className="kicker">Looking this up…</p>
      <div className="h-3 w-3/4 animate-pulse rounded bg-ink/10" />
      <div className="h-3 w-1/2 animate-pulse rounded bg-ink/10" />
    </div>
  );
}
