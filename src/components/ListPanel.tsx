"use client";
import { useStore, useTagsById } from "@/lib/store";
import { usePhotoUrls } from "@/lib/photos";
import { coverPhoto, primaryTag, type Place } from "@/lib/types";
import Panel from "./Panel";
import { fmtDate, Kicker, RatingBadge } from "./ui";

export default function ListPanel({ places, total }: { places: Place[]; total: number }) {
  const tagsById = useTagsById();
  const profile = useStore((s) => s.profile);
  const sort = useStore((s) => s.filter.sort);
  const { setFilter, open, close, fly } = useStore.getState();
  const thumbs = usePhotoUrls(places.map((p) => coverPhoto(p)?.thumb_path).filter((x): x is string => !!x));

  return (
    <Panel
      kicker={<Kicker>{places.length} of {total} places</Kicker>}
      title={<span className="italic">The list</span>}
      onClose={close}
    >
      <div className="mb-3 flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {(["recent", "rating", "visited", "name"] as const).map((s) => (
          <button key={s} type="button" onClick={() => setFilter({ sort: s })}
            className={`chip !py-0.5 !text-xs ${sort === s ? "chip-on" : ""}`}>
            {{ recent: "Recently edited", rating: "Best first", visited: "Last visited", name: "A–Z" }[s]}
          </button>
        ))}
      </div>

      {places.length === 0 ? (
        <p className="py-10 text-center font-display text-xl italic text-ink-2">
          Nothing matches.<br />Your standards are admirable.
        </p>
      ) : (
        <ol className="divide-y divide-rule">
          {places.map((p, i) => {
            const tag = primaryTag(p, tagsById);
            const cover = coverPhoto(p);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 py-3 text-left hover:bg-paper-2/60"
                  onClick={() => {
                    fly(p.lat, p.lng);
                    open("place", p.id);
                  }}
                >
                  <span className="kicker w-6 shrink-0 text-right">{String(i + 1).padStart(2, "0")}</span>
                  <span
                    className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-[10px] border-[1.5px] border-ink text-lg"
                    style={{ background: tag?.color ?? "var(--paper-2)" }}
                  >
                    {cover && thumbs[cover.thumb_path] ? (
                      <img src={thumbs[cover.thumb_path]} alt="" className="size-full object-cover" />
                    ) : (
                      tag?.icon ?? "•"
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-display text-[18px] leading-tight">{p.name}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-xs text-ink-2">
                      {p.rating ? <RatingBadge rating={p.rating} style={profile?.rating_style ?? "stars"} /> : null}
                      <span className="kicker !text-[10px]">
                        {p.status === "visited" ? (p.visit_dates[0] ? fmtDate(p.visit_dates[0], { day: "numeric", month: "short" }) : "Been") : "On the list"}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
