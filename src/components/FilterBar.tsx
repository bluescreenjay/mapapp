"use client";
import { useState } from "react";
import { activeFilterCount, isoDate, weekRange } from "@/lib/filter";
import { useStore } from "@/lib/store";
import { TIER_LABELS } from "@/lib/types";
import { MenuItem, Popover } from "./ui";

export default function FilterBar() {
  const filter = useStore((s) => s.filter);
  const setFilter = useStore((s) => s.setFilter);
  const resetFilter = useStore((s) => s.resetFilter);
  const tags = useStore((s) => s.tags);
  const places = useStore((s) => s.places);
  const profile = useStore((s) => s.profile);
  const [tagQ, setTagQ] = useState("");
  const tiers = profile?.rating_style === "tiers";

  const usage = new Map<string, number>();
  places.forEach((p) => p.tag_ids.forEach((t) => usage.set(t, (usage.get(t) ?? 0) + 1)));
  const sortedTags = [...tags]
    .filter((t) => t.name.includes(tagQ.toLowerCase().replace("#", "")))
    .sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0));

  const selectedTags = tags.filter((t) => filter.tags?.includes(t.id));
  const toggleTag = (id: string) => {
    const cur = new Set(filter.tags ?? []);
    if (cur.has(id)) cur.delete(id);
    else cur.add(id);
    setFilter({ tags: [...cur] });
  };

  const today = new Date();
  const ws = profile?.week_starts_on ?? 1;
  const presets: { label: string; range: [string, string] | null }[] = [
    { label: "Any time", range: null },
    { label: "This week", range: weekRange(today, ws) },
    { label: "Last 30 days", range: [isoDate(new Date(Date.now() - 29 * 864e5)), isoDate(today)] },
    { label: "This year", range: [`${today.getFullYear()}-01-01`, `${today.getFullYear()}-12-31`] },
  ];
  const activePreset = presets.find(
    (p) => (p.range?.[0] ?? undefined) === filter.visitedFrom && (p.range?.[1] ?? undefined) === filter.visitedTo,
  );

  const statusLabel = { all: "Everything", visited: "Been there", want_to_go: "On the list" }[filter.status];
  const ratingLabel = filter.minRating
    ? tiers ? `${TIER_LABELS[filter.minRating]}+` : `★${filter.minRating}+`
    : "Rating";

  return (
    <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none] md:mx-0 md:px-0">
      <Popover label={statusLabel} active={filter.status !== "all"}>
        {(close) =>
          (["all", "visited", "want_to_go"] as const).map((s) => (
            <MenuItem key={s} selected={filter.status === s} onClick={() => { setFilter({ status: s }); close(); }}>
              {{ all: "Everything", visited: "Been there", want_to_go: "On the list" }[s]}
            </MenuItem>
          ))
        }
      </Popover>

      <Popover label={ratingLabel} active={!!filter.minRating}>
        {(close) => (
          <>
            <MenuItem selected={!filter.minRating} onClick={() => { setFilter({ minRating: undefined }); close(); }}>
              Any rating
            </MenuItem>
            {[5, 4, 3, 2].map((n) => (
              <MenuItem key={n} selected={filter.minRating === n} onClick={() => { setFilter({ minRating: n }); close(); }}>
                {tiers ? `${TIER_LABELS[n]}${n < 5 ? " or better" : ""}` : `${"★".repeat(n)}${n < 5 ? " & up" : ""}`}
              </MenuItem>
            ))}
          </>
        )}
      </Popover>

      <Popover
        label={selectedTags.length ? selectedTags.map((t) => t.icon ?? `#${t.name}`).join(" ") : "Tags"}
        active={selectedTags.length > 0}
      >
        {() => (
          <div className="space-y-1">
            <input
              value={tagQ}
              onChange={(e) => setTagQ(e.target.value)}
              placeholder="Find a tag"
              className="field !py-1.5 !text-sm"
              autoFocus
            />
            <div className="flex gap-1 p-1">
              {(["any", "all"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFilter({ tagMode: m })}
                  className={`chip flex-1 justify-center !py-0.5 !text-xs ${filter.tagMode === m ? "chip-on" : ""}`}
                >
                  Match {m}
                </button>
              ))}
            </div>
            {sortedTags.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleTag(t.id)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-paper-2"
              >
                <span
                  className={`grid size-4 place-items-center rounded border-[1.5px] border-ink text-[10px] ${filter.tags?.includes(t.id) ? "bg-ink text-paper" : ""}`}
                >
                  {filter.tags?.includes(t.id) ? "✓" : ""}
                </span>
                <span className="size-2.5 rounded-full border border-ink" style={{ background: t.color }} />
                <span>{t.icon}</span>
                <span className="flex-1">#{t.name}</span>
                <span className="kicker">{usage.get(t.id) ?? 0}</span>
              </button>
            ))}
          </div>
        )}
      </Popover>

      <Popover label={activePreset?.range ? activePreset.label : filter.visitedFrom ? "Custom dates" : "When"} active={!!(filter.visitedFrom || filter.visitedTo)}>
        {(close) => (
          <>
            {presets.map((p) => (
              <MenuItem
                key={p.label}
                selected={activePreset?.label === p.label}
                onClick={() => {
                  setFilter({ visitedFrom: p.range?.[0], visitedTo: p.range?.[1] });
                  close();
                }}
              >
                {p.label}
              </MenuItem>
            ))}
            <div className="rule my-1.5" />
            <div className="grid grid-cols-2 gap-1.5 p-1">
              <label className="kicker">
                From
                <input type="date" className="field mt-1 !px-1.5 !py-1 !text-xs" value={filter.visitedFrom ?? ""}
                  onChange={(e) => setFilter({ visitedFrom: e.target.value || undefined })} />
              </label>
              <label className="kicker">
                To
                <input type="date" className="field mt-1 !px-1.5 !py-1 !text-xs" value={filter.visitedTo ?? ""}
                  onChange={(e) => setFilter({ visitedTo: e.target.value || undefined })} />
              </label>
            </div>
          </>
        )}
      </Popover>

      {activeFilterCount(filter) > 0 && (
        <button type="button" className="btn-ghost shrink-0 px-1" onClick={resetFilter}>
          Clear
        </button>
      )}
    </div>
  );
}
