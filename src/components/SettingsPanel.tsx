"use client";
import { useEffect, useState } from "react";
import { deleteTag, fetchTags, listShareLinks, revokeShareLink, signOut, updateProfile, updateTag } from "@/lib/data";
import { useStore } from "@/lib/store";
import { TAG_PALETTE, type ShareLink, type Tag } from "@/lib/types";
import Panel from "./Panel";
import { fmtDate, Kicker, Toggle } from "./ui";

export default function SettingsPanel() {
  const profile = useStore((s) => s.profile);
  const tags = useStore((s) => s.tags);
  const places = useStore((s) => s.places);
  const { close, setProfile, setTags, toast, load } = useStore.getState();
  const [links, setLinks] = useState<ShareLink[] | null>(null);

  useEffect(() => {
    listShareLinks().then(setLinks).catch(() => setLinks([]));
  }, []);

  const usage = new Map<string, number>();
  places.forEach((p) => p.tag_ids.forEach((t) => usage.set(t, (usage.get(t) ?? 0) + 1)));

  const patchProfile = async (patch: Parameters<typeof updateProfile>[0]) => {
    if (!profile) return;
    setProfile({ ...profile, ...patch });
    await updateProfile(patch).catch((e) => toast(e.message));
  };

  const patchTag = async (t: Tag, patch: Partial<Tag>) => {
    setTags(tags.map((x) => (x.id === t.id ? { ...x, ...patch } : x)));
    try {
      await updateTag(t.id, patch);
    } catch (e) {
      toast((e as Error).message.includes("duplicate") ? "You already have that tag." : (e as Error).message);
      setTags(await fetchTags());
    }
  };

  const removeTag = async (t: Tag) => {
    const n = usage.get(t.id) ?? 0;
    if (!confirm(`Delete #${t.name}?${n ? ` It's on ${n} place${n > 1 ? "s" : ""}.` : ""}`)) return;
    await deleteTag(t.id).catch((e) => toast(e.message));
    const s = useStore.getState();
    load({
      tags: s.tags.filter((x) => x.id !== t.id),
      profile: s.profile,
      places: s.places.map((p) => ({
        ...p,
        tag_ids: p.tag_ids.filter((id) => id !== t.id),
        primary_tag_id: p.primary_tag_id === t.id ? null : p.primary_tag_id,
      })),
    });
  };

  return (
    <Panel kicker={<Kicker>Settings</Kicker>} title={<span className="italic">House rules</span>} onClose={close}>
      <div className="space-y-7">
        <section className="space-y-2">
          <Kicker n={1}>Ratings look like</Kicker>
          <div className="flex gap-2">
            {(["stars", "tiers"] as const).map((s) => (
              <button key={s} type="button" onClick={() => patchProfile({ rating_style: s })}
                className={`chip flex-1 justify-center !py-2 ${profile?.rating_style === s ? "chip-on" : ""}`}>
                {s === "stars" ? "★★★★☆" : "Obsessed · Meh · …"}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between pt-2 text-sm">
            Weeks start on
            <select
              value={profile?.week_starts_on ?? 1}
              onChange={(e) => patchProfile({ week_starts_on: Number(e.target.value) })}
              className="field !w-auto !py-1 !text-sm"
            >
              {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>
          </label>
          <Toggle
            checked={profile?.enrichment_enabled !== false}
            onChange={(v) => patchProfile({ enrichment_enabled: v })}
            label="Look up hours, tips & reviews for my places"
          />
          <p className="text-xs text-ink-2">
            Sends a place&apos;s name and address to Google and a web search. Never your notes, ratings or tags.
          </p>
        </section>

        <section className="space-y-2">
          <Kicker n={2}>Tags</Kicker>
          <ul className="divide-y divide-rule">
            {[...tags].sort((a, b) => a.name.localeCompare(b.name)).map((t) => (
              <TagRow key={t.id} tag={t} uses={usage.get(t.id) ?? 0} onPatch={(p) => patchTag(t, p)} onDelete={() => removeTag(t)} />
            ))}
          </ul>
          <p className="text-xs text-ink-2">New tags are made when you type them on a place.</p>
        </section>

        <section className="space-y-2">
          <Kicker n={3}>Share links</Kicker>
          {links === null ? (
            <p className="kicker">Loading…</p>
          ) : links.length === 0 ? (
            <p className="text-sm text-ink-2">None yet. Make one from Export.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {links.map((l) => {
                const dead = !!l.revoked_at || (!!l.expires_at && new Date(l.expires_at) < new Date());
                return (
                  <li key={l.id} className={`flex items-center gap-2 py-2.5 ${dead ? "opacity-50" : ""}`}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{l.title ?? "Untitled"}</p>
                      <p className="kicker !text-[10px]">
                        {fmtDate(l.created_at.slice(0, 10))} · {l.view_count} views
                        {l.revoked_at ? " · revoked" : l.expires_at ? ` · until ${fmtDate(l.expires_at.slice(0, 10))}` : ""}
                      </p>
                    </div>
                    {!dead && (
                      <>
                        <button type="button" className="btn-ghost !text-xs" onClick={async () => {
                          await navigator.clipboard.writeText(`${location.origin}/s/${l.token}`);
                          toast("Copied.");
                        }}>copy</button>
                        <button type="button" className="btn-ghost !text-xs" onClick={async () => {
                          await revokeShareLink(l.id);
                          setLinks(await listShareLinks());
                          toast("Revoked. Door's shut.");
                        }}>revoke</button>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <div className="rule" />
        <button type="button" className="btn-secondary" onClick={signOut}>Sign out</button>
      </div>
    </Panel>
  );
}

function TagRow({ tag, uses, onPatch, onDelete }: {
  tag: Tag;
  uses: number;
  onPatch: (p: Partial<Tag>) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(tag.name);
  const [icon, setIcon] = useState(tag.icon ?? "");

  return (
    <li className="py-2.5">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => setEditing((e) => !e)}
          className="grid size-8 place-items-center rounded-[9px] border-[1.5px] border-ink" style={{ background: tag.color }}>
          {tag.icon ?? ""}
        </button>
        <button type="button" className="flex-1 text-left text-sm" onClick={() => setEditing((e) => !e)}>
          #{tag.name}
        </button>
        <span className="kicker">{uses}</span>
      </div>
      {editing && (
        <div className="mt-2 space-y-2 rounded-[10px] bg-paper-2 p-2.5">
          <div className="flex gap-2">
            <input value={icon} onChange={(e) => setIcon(e.target.value)} onBlur={() => onPatch({ icon: icon.trim() || null })}
              className="field !w-14 text-center" maxLength={8} aria-label="Emoji" placeholder="🙂" />
            <input value={name}
              onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 32))}
              onBlur={() => name && name !== tag.name && onPatch({ name })}
              className="field" aria-label="Tag name" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TAG_PALETTE.map((c) => (
              <button key={c} type="button" aria-label={c} onClick={() => onPatch({ color: c })}
                className={`size-6 rounded-full border-[1.5px] border-ink ${tag.color.toLowerCase() === c.toLowerCase() ? "ring-2 ring-accent ring-offset-1" : ""}`}
                style={{ background: c }} />
            ))}
          </div>
          <button type="button" className="btn-ghost !text-xs" onClick={onDelete}>Delete tag</button>
        </div>
      )}
    </li>
  );
}
