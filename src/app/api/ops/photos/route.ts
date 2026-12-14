import { revalidateTag } from "next/cache";
import { getEvents } from "@/lib/data";
import { requireAdmin } from "@/lib/ops";
import { photoKey } from "@/lib/photo-key";
import { adminClient } from "@/lib/supabase-admin";

const BUCKET = "event-photos";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const failed = (message: string) => json({ error: "server", message }, 500);

/** Every upcoming event and activity, with the photo it shows now. */
export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if ("error" in admin) return admin.error;
  const chosen = await adminClient().from("event_photos").select("key");
  if (chosen.error) return failed("The photo table isn't set up yet.");
  const custom = new Set(chosen.data.map((r) => r.key as string));
  const seen = new Set<string>();
  const events = (await getEvents())
    .filter((e) => !e.placeholder && !seen.has(photoKey(e)) && seen.add(photoKey(e)))
    .map((e) => ({ key: photoKey(e), title: e.title, organizer: e.organizer, when: e.recurrence ?? e.date, image: e.image ?? null, custom: custom.has(photoKey(e)) }));
  return json({ events });
}

/** Saves an uploaded picture (base64 JPEG) as the photo for one event. */
export async function POST(request: Request) {
  const admin = await requireAdmin(request);
  if ("error" in admin) return admin.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.key !== "string" || typeof body?.data !== "string") return json({ error: "invalid", message: "Choose a photo first." }, 422);
  const bytes = Buffer.from(body.data, "base64");
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return json({ error: "invalid", message: "That file isn't a photo we can read." }, 422);

  const db = adminClient();
  const path = `${crypto.randomUUID()}.jpg`;
  const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "image/jpeg", cacheControl: "31536000" });
  if (up.error) return failed(up.error.message);
  const url = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const { error } = await db.from("event_photos").upsert({ key: body.key, url, updated_at: new Date().toISOString() });
  if (error) return failed(error.message);
  revalidateTag("events", { expire: 0 });
  return json({ ok: true, url });
}

/** Goes back to the organizer's own photo. */
export async function DELETE(request: Request) {
  const admin = await requireAdmin(request);
  if ("error" in admin) return admin.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.key !== "string") return json({ error: "invalid", message: "Which event?" }, 422);
  const { error } = await adminClient().from("event_photos").delete().eq("key", body.key);
  if (error) return failed(error.message);
  revalidateTag("events", { expire: 0 });
  return json({ ok: true });
}
