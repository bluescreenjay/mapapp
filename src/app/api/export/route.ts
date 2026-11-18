import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { FORMAT_META, render, toExportPlaces } from "@/lib/export";
import { applyFilter, FilterState } from "@/lib/filter";
import { loadUserData, signPhotoUrls } from "@/lib/server-data";
import { supabaseServer } from "@/lib/supabase/server";

const Body = z.object({
  format: z.enum(["md", "csv", "json", "geojson"]),
  filter: FilterState.nullable(),
  title: z.string().max(120).default("My places"),
  includeNotes: z.boolean().default(true),
  includePhotos: z.boolean().default(false),
  groupBy: z.enum(["none", "tag", "status"]).default("none"),
  inline: z.boolean().default(false),
});

const PHOTO_TTL = 7 * 24 * 3600;

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const b = parsed.data;

  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { places, tags, profile } = await loadUserData(sb);
  const tagsById = new Map(tags.map((t) => [t.id, t]));
  const filter = b.filter ?? FilterState.parse({});
  const selected = applyFilter(places, filter, { tagsById });

  const urls = b.includePhotos
    ? await signPhotoUrls(sb, selected.flatMap((p) => p.photos.map((ph) => ph.storage_path)), PHOTO_TTL)
    : new Map<string, string>();

  const rows = toExportPlaces(selected, tagsById, { includeNotes: b.includeNotes, photoUrl: (p) => urls.get(p) });
  const body = render(b.format, rows, {
    title: b.title,
    includeNotes: b.includeNotes,
    ratingStyle: profile?.rating_style ?? "stars",
    groupBy: b.groupBy,
    filter: b.filter ?? {},
  });

  const meta = FORMAT_META[b.format];
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(body, {
    headers: {
      "Content-Type": meta.mime,
      "Cache-Control": "private, no-store",
      ...(b.inline ? {} : { "Content-Disposition": `attachment; filename="spotted-${date}.${meta.ext}"` }),
    },
  });
}
