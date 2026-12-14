import "server-only";
import { cleanDraft, findExisting, safePublicUrl, validateDraft, CATEGORIES, type DraftEvent, type ExistingEvent } from "./quick-add";
import { fetchOgImage } from "./ingest/og-image";

/** One event found on a page, ready to review. */
export interface SweepItem {
  draft: DraftEvent;
  /** The event is already listed; it is shown but not pre-selected. */
  duplicate?: ExistingEvent;
  /** The organizer's photo for this event, when its own page has one. */
  image?: string;
  /** The page gave no link for this event itself, so the listing page's link is used and no photo is looked up. */
  sharedLink: boolean;
}

export interface SweepResult { items: SweepItem[]; found: number; past: number }

const MAX_EVENTS = 30;
const hst = () => new Date().toLocaleDateString("en-CA", { timeZone: "Pacific/Honolulu" });
const TRACKING = /^(utm_|aff$|fbclid$|gclid$|mc_|ref$|ref_)/i;

/** Turns links into "text [link: address]" so the event links survive the move to plain text. Exported for checks. */
export function inlineLinks(html: string, base: URL): string {
  return html.replace(/<a\b[^>]*?\bhref=["']([^"'#]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
    try {
      const abs = new URL(href.replace(/&amp;/g, "&"), base);
      if (!/^https?:$/.test(abs.protocol)) return inner;
      for (const k of [...abs.searchParams.keys()]) if (TRACKING.test(k)) abs.searchParams.delete(k);
      return ` ${inner} [link: ${abs.origin}${abs.pathname}${abs.search}] `;
    } catch { return inner; }
  });
}

/** A listing page as text: its social tags and structured data first, then the visible text with links kept. */
export async function listingText(raw: string): Promise<string> {
  const u = safePublicUrl(raw);
  if (!u) throw new Error("That link doesn't look like a public web page.");
  const res = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (compatible; PathCrossBot/1.0)" }, signal: AbortSignal.timeout(12_000), redirect: "follow" });
  if (!res.ok) throw new Error(`The page answered ${res.status}. Use Quick add with a screenshot instead.`);
  const html = (await res.text()).slice(0, 900_000);
  const ld = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim()).join("\n").slice(0, 12_000);
  const body = inlineLinks(html.replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " "), new URL(res.url || u.toString()))
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  return `${ld}\n${body}`.slice(0, 32_000);
}

const FIELDS = {
  title: { type: "string" }, date: { type: "string", description: "YYYY-MM-DD" },
  start_time: { type: "string", description: "24h HH:MM, Hawaii time" }, end_time: { type: "string", description: "24h HH:MM, empty if not stated" },
  venue: { type: "string", description: "Place name only" }, address: { type: "string" }, organizer: { type: "string" },
  description: { type: "string", description: "1-2 plain sentences from the page" }, price: { type: "string", description: "e.g. Free, $15, or empty" },
  category: { type: "string", enum: CATEGORIES },
  source_url: { type: "string", description: "This event's OWN page, taken from a [link: ...] marker next to it. Empty if there isn't one." },
  registration_url: { type: "string" },
};

const TOOL = {
  name: "record_events",
  description: "Record every dated event on the page. Use an empty string for anything not stated; never guess.",
  input_schema: { type: "object", properties: { events: { type: "array", items: { type: "object", properties: FIELDS, required: ["title", "date", "start_time"] } } }, required: ["events"] },
};

async function askModel(content: string): Promise<unknown[]> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set in Vercel yet.");
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 8000, tools: [TOOL], tool_choice: { type: "tool", name: "record_events" }, messages: [{ role: "user", content }] }),
    signal: AbortSignal.timeout(40_000),
  });
  if (!res.ok) throw new Error(`The AI service answered ${res.status}.`);
  const out = (await res.json()) as { content?: { type: string; input?: { events?: unknown } }[] };
  const events = out.content?.find((c) => c.type === "tool_use")?.input?.events;
  return Array.isArray(events) ? events : [];
}

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Reads one page (an organizer's events page, a month calendar or a single event) and lists the upcoming events on it. */
export async function sweepLink(link: string): Promise<SweepResult> {
  const started = Date.now();
  const text = await listingText(link);
  const today = hst();
  const raw = await askModel(`Today is ${today} in Honolulu. Below is a web page: ${link}\nList EVERY event on it that has a specific date (at most ${MAX_EVENTS}), for a Honolulu-area professional/networking audience. If the page is a single event, list just that one. Times are Hawaii time. If a date has no year, use the next upcoming one. Skip ongoing groups with no date, and skip anything already past. For each event, source_url must be that event's own page, copied exactly from a [link: ...] marker beside it; leave it empty rather than using the page's own address or guessing. Never invent details.\n\n${text}`);

  const seen = new Set<string>();
  const drafts: { draft: DraftEvent; sharedLink: boolean }[] = [];
  let past = 0;
  for (const r of raw.slice(0, MAX_EVENTS)) {
    const draft = cleanDraft(r);
    const sharedLink = !draft.source_url || draft.source_url.replace(/\/+$/, "") === link.replace(/\/+$/, "");
    if (!draft.source_url) draft.source_url = link;
    if (validateDraft(draft)) continue;
    if (draft.date < today) { past++; continue; }
    const k = `${draft.date}|${norm(draft.title)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    drafts.push({ draft, sharedLink });
  }
  drafts.sort((a, b) => (a.draft.date + a.draft.start_time).localeCompare(b.draft.date + b.draft.start_time));

  const items: SweepItem[] = drafts.map((d) => ({ ...d }));
  // Already listed? A link shared by the whole page can't answer that, so those are matched by title and date alone.
  for (let i = 0; i < items.length; i += 5) {
    await Promise.all(items.slice(i, i + 5).map(async (it) => {
      it.duplicate = (await findExisting(it.sharedLink ? [] : [it.draft.source_url, it.draft.registration_url], it.draft.title, it.draft.date).catch(() => null)) ?? undefined;
    }));
  }
  // Photos from each event's own page, as many as fit in the time left.
  const todo = items.filter((it) => !it.duplicate && !it.sharedLink);
  for (let i = 0; i < todo.length && Date.now() - started < 42_000; i += 6) {
    await Promise.all(todo.slice(i, i + 6).map(async (it) => { it.image = (await fetchOgImage(it.draft.source_url)) ?? undefined; }));
  }
  return { items, found: raw.length, past };
}
