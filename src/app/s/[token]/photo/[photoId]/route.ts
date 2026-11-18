import { NextResponse, type NextRequest } from "next/server";
import { loadShare } from "@/lib/server-data";
import { PHOTO_BUCKET } from "@/lib/supabase/env";
import { supabaseAdmin } from "@/lib/supabase/server";

/** Photo proxy for share pages: only photos covered by a live token, via short-lived signed URLs. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string; photoId: string }> }) {
  const { token, photoId } = await params;
  const share = await loadShare(token);
  const photo = share?.places.flatMap((p) => p.photos).find((p) => p.id === photoId);
  if (!photo) return new NextResponse("Not found", { status: 404 });

  const path = req.nextUrl.searchParams.get("size") === "thumb" ? photo.thumb_path : photo.storage_path;
  const { data } = await supabaseAdmin().storage.from(PHOTO_BUCKET).createSignedUrl(path, 300);
  if (!data?.signedUrl) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "Cache-Control": "private, max-age=240" } });
}
