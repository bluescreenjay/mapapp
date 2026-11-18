"use client";
import { useState } from "react";
import { createShareLink } from "@/lib/data";
import { filterTitle, FORMAT_META, type ExportFormat } from "@/lib/export";
import { EMPTY_FILTER } from "@/lib/filter";
import { useStore, useTagsById } from "@/lib/store";
import Panel from "./Panel";
import { Kicker, Toggle } from "./ui";

export default function ExportPanel({ count, total }: { count: number; total: number }) {
  const filter = useStore((s) => s.filter);
  const tagsById = useTagsById();
  const { close, toast } = useStore.getState();
  const [scope, setScope] = useState<"filtered" | "all">(count < total ? "filtered" : "all");
  const [includeNotes, setIncludeNotes] = useState(true);
  const [includePhotos, setIncludePhotos] = useState(false);
  const [groupBy, setGroupBy] = useState<"none" | "tag" | "status">("tag");
  const [busy, setBusy] = useState<string | null>(null);
  const [expires, setExpires] = useState<number | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);

  const activeFilter = scope === "all" ? EMPTY_FILTER : filter;
  const title = scope === "all" ? "My places" : filterTitle(filter, tagsById);
  const n = scope === "all" ? total : count;

  const request = async (format: ExportFormat, inline = false) => {
    const res = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format, filter: activeFilter, title, includeNotes, includePhotos, groupBy, inline }),
    });
    if (!res.ok) throw new Error(`Export failed (${res.status})`);
    return res;
  };

  const download = async (format: ExportFormat) => {
    setBusy(format);
    try {
      const blob = await (await request(format)).blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `spotted-${new Date().toISOString().slice(0, 10)}.${FORMAT_META[format].ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const copyMd = async () => {
    setBusy("copy");
    try {
      const text = await (await request("md", true)).text();
      await navigator.clipboard.writeText(text);
      toast("Markdown copied. Paste it somewhere nice.");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    setBusy("share");
    try {
      const link = await createShareLink({
        title,
        filter: activeFilter,
        include_notes: includeNotes,
        include_photos: includePhotos,
        expires_days: expires,
      });
      const url = `${location.origin}/s/${link.token}`;
      setShareUrl(url);
      await navigator.clipboard.writeText(url).catch(() => {});
      toast("Link copied. Only people with it can peek.");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel kicker={<Kicker>Export · {n} places</Kicker>} title={<span className="italic">Take it with you</span>} onClose={close}>
      <div className="space-y-6">
        <section className="space-y-2">
          <Kicker n={1}>What</Kicker>
          <div className="flex gap-2">
            <button type="button" onClick={() => setScope("filtered")} className={`chip flex-1 justify-center !py-2 ${scope === "filtered" ? "chip-on" : ""}`}>
              Current filters ({count})
            </button>
            <button type="button" onClick={() => setScope("all")} className={`chip flex-1 justify-center !py-2 ${scope === "all" ? "chip-on" : ""}`}>
              Everything ({total})
            </button>
          </div>
          <p className="font-display text-lg italic">“{title}”</p>
        </section>

        <section>
          <Kicker n={2}>Include</Kicker>
          <Toggle checked={includeNotes} onChange={setIncludeNotes} label="Your notes" />
          <Toggle checked={includePhotos} onChange={setIncludePhotos} label="Photo links" />
          <div className="flex items-center justify-between py-1.5 text-sm">
            <span>Group Markdown by</span>
            <div className="flex gap-1">
              {(["tag", "status", "none"] as const).map((g) => (
                <button key={g} type="button" onClick={() => setGroupBy(g)} className={`chip !py-0.5 !text-xs ${groupBy === g ? "chip-on" : ""}`}>
                  {g}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-2">
          <Kicker n={3}>Download</Kicker>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(FORMAT_META) as ExportFormat[]).map((f) => (
              <button key={f} type="button" className="btn-secondary" disabled={!!busy || n === 0} onClick={() => download(f)}>
                {busy === f ? "…" : `.${FORMAT_META[f].ext}`}
              </button>
            ))}
          </div>
          <button type="button" className="btn-ghost" disabled={!!busy || n === 0} onClick={copyMd}>
            {busy === "copy" ? "Copying…" : "Copy as Markdown"}
          </button>
        </section>

        <section className="space-y-2">
          <Kicker n={4}>Share a read-only link</Kicker>
          <p className="text-sm text-ink-2">
            A live view of this list: new places that match show up automatically. Revoke it any time in Settings.
          </p>
          <div className="flex items-center gap-1.5">
            <span className="kicker mr-1">Expires</span>
            {[null, 7, 30].map((d) => (
              <button key={String(d)} type="button" onClick={() => setExpires(d)} className={`chip !py-0.5 !text-xs ${expires === d ? "chip-on" : ""}`}>
                {d ? `${d} days` : "never"}
              </button>
            ))}
          </div>
          <button type="button" className="btn-primary w-full" disabled={!!busy || n === 0} onClick={share}>
            {busy === "share" ? "Making link…" : "Create share link"}
          </button>
          {shareUrl && (
            <input readOnly value={shareUrl} onFocus={(e) => e.target.select()} className="field font-mono !text-xs" />
          )}
        </section>
      </div>
    </Panel>
  );
}
