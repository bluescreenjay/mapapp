"use client";
import { useEffect, useMemo, useState } from "react";
import { fetchPlace, savePlace } from "@/lib/data";
import { isoDate } from "@/lib/filter";
import { deletePhoto, MAX_PHOTOS, reorderPhotos, uploadPhoto } from "@/lib/photos";
import { useStore } from "@/lib/store";
import { canRate, type Draft, type Photo, type Place, type Status } from "@/lib/types";
import Panel from "../Panel";
import { Kicker, RatingInput } from "../ui";
import { PhotoEditor, type PendingPhoto } from "./PhotoStrip";
import TagInput from "./TagInput";

const NOTE_MAX = 500;

export default function PlaceForm({ place, draft, userId }: { place?: Place; draft?: Draft; userId: string }) {
  const tags = useStore((s) => s.tags);
  const profile = useStore((s) => s.profile);
  const { upsertPlace, setTags, open, close, pop, toast } = useStore.getState();
  const tagsById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const id = useMemo(() => place?.id ?? crypto.randomUUID(), [place?.id]);
  const [name, setName] = useState(place?.name ?? draft?.name ?? "");
  const [address, setAddress] = useState(place?.address ?? draft?.address ?? "");
  const [status, setStatus] = useState<Status>(place?.status ?? "visited");
  const [visitedOn, setVisitedOn] = useState<string>(isoDate(new Date()));
  const [rating, setRating] = useState<number | null>(place?.rating ?? null);
  const [note, setNote] = useState(place?.note ?? "");
  const [tagNames, setTagNames] = useState<string[]>(
    place?.tag_ids.map((t) => tagsById.get(t)?.name).filter((n): n is string => !!n) ?? [],
  );
  const [primary, setPrimary] = useState<string | null>(
    place?.primary_tag_id ? tagsById.get(place.primary_tag_id)?.name ?? null : null,
  );
  const [photos, setPhotos] = useState<Photo[]>(place?.photos ?? []);
  const [pending, setPending] = useState<PendingPhoto[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // follow a dragged draft pin's new location
  const lat = draft?.lat ?? place?.lat ?? 0;
  const lng = draft?.lng ?? place?.lng ?? 0;
  useEffect(() => {
    if (draft && !place) {
      setName((n) => n || draft.name);
      setAddress((a) => a || draft.address || "");
    }
  }, [draft, place]);

  useEffect(() => () => pending.forEach((p) => URL.revokeObjectURL(p.preview)), []); // eslint-disable-line

  const visitCount = place?.visit_dates.length ?? 0;
  const hasVisits = visitCount > 0;
  const showDate = status === "visited" && !hasVisits;
  const rateable = canRate(status, visitCount);

  const changeStatus = (s: Status) => {
    setStatus(s);
    if (!canRate(s, visitCount) && rating != null) {
      const prev = rating;
      setRating(null);
      toast("Rating removed. You can rate it once you've been.", {
        label: "Undo",
        run: () => {
          setStatus("visited");
          setRating(prev);
        },
      });
    }
  };

  const addFiles = (files: File[]) => {
    const room = MAX_PHOTOS - photos.length - pending.length;
    if (files.length > room) toast("Five's plenty. You're not a food blogger. (…are you?)");
    setPending((p) => [
      ...p,
      ...files.slice(0, Math.max(room, 0)).map((file) => ({
        key: crypto.randomUUID(),
        file,
        preview: URL.createObjectURL(file),
        status: "queued" as const,
      })),
    ]);
  };

  const onDeletePhoto = async (ph: Photo) => {
    setPhotos((list) => list.filter((x) => x.id !== ph.id));
    try {
      await deletePhoto(ph);
    } catch (e) {
      toast(`Couldn't delete photo: ${(e as Error).message}`);
    }
  };

  const onMakeCover = async (ph: Photo) => {
    const ordered = [ph, ...photos.filter((x) => x.id !== ph.id)];
    setPhotos(ordered);
    if (place) await reorderPhotos(place.id, ordered).catch(() => toast("Couldn't reorder."));
  };

  const save = async () => {
    setError(null);
    if (!name.trim()) return setError("Give it a name.");
    setSaving(true);
    try {
      const { tags: newTags } = await savePlace({
        id,
        name: name.trim(),
        address: address.trim() || null,
        lat,
        lng,
        google_place_id: place?.google_place_id ?? null,
        geocoder_ref: draft?.geocoder_ref ?? null,
        status,
        visited_on: showDate ? visitedOn : null,
        rating: rateable ? rating : null,
        note: note.trim() || null,
        tag_names: tagNames,
        primary_tag: primary,
      });
      setTags(newTags);

      // photos after the place exists (path = user/place/photo)
      let pos = photos.length;
      let failed = 0;
      for (const p of pending.filter((x) => x.status !== "error")) {
        setPending((list) => list.map((x) => (x.key === p.key ? { ...x, status: "uploading" } : x)));
        try {
          await uploadPhoto(userId, id, p.file, pos++);
          setPending((list) => list.filter((x) => x.key !== p.key));
        } catch (e) {
          failed++;
          setPending((list) => list.map((x) => (x.key === p.key ? { ...x, status: "error", error: (e as Error).message } : x)));
        }
      }
      let finalPlace = await fetchPlace(id);
      if (!finalPlace.cover_photo_id && finalPlace.photos[0]) {
        await reorderPhotos(id, finalPlace.photos);
        finalPlace = { ...finalPlace, cover_photo_id: finalPlace.photos[0].id };
      }
      upsertPlace(finalPlace);
      if (failed) {
        toast(`${failed} photo${failed > 1 ? "s" : ""} didn't make it. Try again from Edit.`);
      }
      if (!place) pop(id);
      open("place", id);
      if (!place) toast(status === "visited" ? "Pinned. Look at you, going places." : "On the list. No pressure.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const noteLen = note.length;

  return (
    <Panel
      kicker={<Kicker>{place ? "Editing" : "New spot"}</Kicker>}
      title={
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="What's it called?"
          maxLength={200}
          className="w-full bg-transparent font-display italic outline-none placeholder:text-ink-2/50"
          aria-label="Place name"
        />
      }
      onClose={() => (place ? open("place", place.id) : close())}
      footer={
        <div className="flex items-center gap-3">
          {error && <p className="flex-1 text-sm text-accent">{error}</p>}
          <div className="flex-1" />
          <button type="button" className="btn-ghost" onClick={() => (place ? open("place", place.id) : close())}>
            Cancel
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={saving}>
            {saving ? "Saving…" : place ? "Save" : "Pin it"}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Address (optional)"
          className="w-full bg-transparent font-mono text-xs uppercase tracking-wide text-ink-2 outline-none"
          aria-label="Address"
        />

        <section className="space-y-2">
          <Kicker n={1}>Status</Kicker>
          <div className="flex gap-2">
            {(["visited", "want_to_go"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => changeStatus(s)}
                className={`chip flex-1 justify-center !py-2 !text-sm ${status === s ? "chip-on" : ""}`}
              >
                {s === "visited" ? "✓ Been there" : "🔖 On the list"}
              </button>
            ))}
          </div>
          {showDate && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {[
                ["Today", isoDate(new Date())],
                ["Yesterday", isoDate(new Date(Date.now() - 864e5))],
              ].map(([label, d]) => (
                <button key={label} type="button" onClick={() => setVisitedOn(d)}
                  className={`chip !py-0.5 !text-xs ${visitedOn === d ? "chip-on" : ""}`}>
                  {label}
                </button>
              ))}
              <input type="date" value={visitedOn} max={isoDate(new Date())}
                onChange={(e) => setVisitedOn(e.target.value)} className="field !w-auto !py-1 !text-sm" aria-label="Visit date" />
            </div>
          )}
        </section>

        <section className="space-y-2">
          <Kicker n={2}>Verdict</Kicker>
          {rateable ? (
            <RatingInput value={rating} onChange={setRating} style={profile?.rating_style ?? "stars"} />
          ) : (
            <p className="text-sm text-ink-2">No verdict yet. Go, then come back and rate it.</p>
          )}
        </section>

        <section className="space-y-2">
          <Kicker n={3}>Tags</Kicker>
          <TagInput value={tagNames} primary={primary} onChange={setTagNames} onPrimary={setPrimary} tags={tags} />
        </section>

        <section className="space-y-2">
          <Kicker n={4}>Notes</Kicker>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
            placeholder="What should future-you remember?"
            rows={3}
            className="field resize-none font-display text-[17px] italic leading-snug"
          />
          <div className={`kicker text-right ${noteLen >= NOTE_MAX ? "!text-accent" : noteLen >= 280 ? "!text-[#C98A00]" : ""}`}>
            {noteLen} / {NOTE_MAX}
          </div>
        </section>

        <section className="space-y-2">
          <Kicker n={5}>Photos</Kicker>
          <PhotoEditor
            photos={photos}
            pending={pending}
            onAddFiles={addFiles}
            onDelete={onDeletePhoto}
            onMakeCover={onMakeCover}
            onRemovePending={(k) => setPending((l) => l.filter((x) => x.key !== k))}
            busy={saving}
          />
        </section>

        <p className="kicker">
          {lat.toFixed(5)}, {lng.toFixed(5)} {draft && !place && "· drag the pin to adjust"}
        </p>
      </div>
    </Panel>
  );
}
