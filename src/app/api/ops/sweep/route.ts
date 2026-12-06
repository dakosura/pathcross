import { requireAdmin } from "@/lib/ops";
import { sweepLink } from "@/lib/sweep";

// Month sweep, step 1: reads ONE page (the screen sends its links one at a time) and returns the upcoming events on it to review.
export const maxDuration = 60;

export async function POST(request: Request) {
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  try {
    const admin = await requireAdmin(request);
    if ("error" in admin) return admin.error;

    const b = (await request.json().catch(() => ({}))) as { link?: unknown };
    const link = typeof b.link === "string" ? b.link.trim() : "";
    if (!/^https?:\/\//i.test(link)) return json({ error: "empty", message: "Paste a link that starts with https://" }, 422);
    return json(await sweepLink(link));
  } catch (err) {
    return json({ error: "server", message: err instanceof Error ? err.message : "Something went wrong." }, 500);
  }
}
