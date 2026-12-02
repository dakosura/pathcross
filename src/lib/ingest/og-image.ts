const UA = "PathCrossBot/1.0 (event aggregator)";

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").trim();

/**
 * The photo an organizer chose for their event page (its og:image tag), or
 * undefined when the page has none or can't be read. Only https links are kept.
 */
export async function fetchOgImage(pageUrl: string): Promise<string | undefined> {
  try {
    const u = new URL(pageUrl);
    if (u.protocol !== "https:") return undefined;
    const res = await fetch(u, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8_000), cache: "no-store" });
    if (!res.ok) return undefined;
    return ogImageFrom((await res.text()).slice(0, 400_000), u);
  } catch {
    return undefined;
  }
}

/** Reads the og:image (or twitter:image) value out of page HTML. Exported for tests. */
export function ogImageFrom(html: string, base: URL): string | undefined {
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const t = tag[0];
    if (!/(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["']/i.test(t)) continue;
    const raw = t.match(/content=["']([^"']+)["']/i)?.[1];
    if (!raw) continue;
    try {
      const abs = new URL(decode(raw), base);
      if (abs.protocol === "https:") return abs.toString();
    } catch { /* try the next tag */ }
  }
  return undefined;
}
