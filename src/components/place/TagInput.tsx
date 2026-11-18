"use client";
import { useState } from "react";
import type { Tag } from "@/lib/types";

const slug = (s: string) =>
  s.toLowerCase().replace(/^#/, "").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);

/** Tag names in, tag names out. New names are created on save by the save_place RPC. */
export default function TagInput({ value, primary, onChange, onPrimary, tags }: {
  value: string[];
  primary: string | null;
  onChange: (names: string[]) => void;
  onPrimary: (name: string) => void;
  tags: Tag[];
}) {
  const [q, setQ] = useState("");
  const byName = new Map(tags.map((t) => [t.name, t]));
  const s = slug(q);
  const suggestions = tags.filter((t) => !value.includes(t.name) && (!s || t.name.includes(s))).slice(0, 8);
  const canCreate = s && !byName.has(s) && !value.includes(s);

  const add = (name: string) => {
    if (!name || value.includes(name) || value.length >= 10) return;
    onChange([...value, name]);
    setQ("");
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((name) => {
            const t = byName.get(name);
            const isPrimary = (primary ?? value[0]) === name;
            return (
              <span key={name} className={`chip !pr-1.5 ${isPrimary ? "ring-2 ring-accent ring-offset-1 ring-offset-paper" : ""}`}>
                <button
                  type="button"
                  title={isPrimary ? "Primary tag (sets the pin)" : "Make primary"}
                  onClick={() => onPrimary(name)}
                  className="flex items-center gap-1.5"
                >
                  <span className="size-2.5 rounded-full border border-ink" style={{ background: t?.color ?? "#FF5A36" }} />
                  {t?.icon && <span>{t.icon}</span>}#{name}
                  {!t && <span className="kicker !text-[9px]">new</span>}
                </button>
                <button type="button" aria-label={`Remove ${name}`} className="px-1 opacity-60 hover:opacity-100"
                  onClick={() => onChange(value.filter((v) => v !== name))}>
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "," || e.key === " ") {
            if (!s) return;
            e.preventDefault();
            add(suggestions.find((t) => t.name === s)?.name ?? (canCreate ? s : suggestions[0]?.name ?? ""));
          }
          if (e.key === "Backspace" && !q && value.length) onChange(value.slice(0, -1));
        }}
        placeholder={value.length >= 10 ? "That's plenty of tags" : "#add a tag"}
        disabled={value.length >= 10}
        className="field"
        aria-label="Add tag"
      />
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map((t) => (
          <button key={t.id} type="button" onClick={() => add(t.name)} className="chip !border-dashed !py-0.5 !text-[12px] hover:bg-paper-2">
            {t.icon} #{t.name}
          </button>
        ))}
        {canCreate && (
          <button type="button" onClick={() => add(s)} className="chip !py-0.5 !text-[12px] bg-accent text-accent-ink">
            ＋ create #{s}
          </button>
        )}
      </div>
    </div>
  );
}
