"use client";
import { useMemo, useState } from "react";
import { EventPhoto } from "./EventPhoto";

const CATEGORIES = ["General Professional", "Tech", "Startup", "Finance", "Real Estate", "Community", "Food & Drink", "Fitness", "Sports", "Volunteer"];

interface Draft { title: string; date: string; start_time: string; end_time: string; venue: string; address: string; organizer: string; description: string; price: string; category: string; source_url: string; registration_url: string }
interface Found { key: string; from: string; draft: Draft; duplicate?: { title: string; date: string }; image?: string; sharedLink: boolean; checked: boolean; state?: "added" | "listed" | "failed"; error?: string }

const input = "w-full rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-moss";
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Pacific/Honolulu" });
const nextMonth = (ym: string) => { const [y, m] = ym.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };
const nice = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

/** Reads several links, or whole listing pages, and lists every upcoming event on them so a month can be added in one go. */
export function MonthSweep({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [range, setRange] = useState<"all" | "this" | "next">("all");
  const [busy, setBusy] = useState<"read" | "add" | null>(null);
  const [progress, setProgress] = useState("");
  const [notes, setNotes] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);

  const call = async (path: string, body: unknown) => {
    const res = await fetch(path, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.message ?? (out.error === "signed-out" ? "Your sign-in expired. Reload the page." : "Something went wrong."));
    return out;
  };

  const sweep = async () => {
    const list = [...new Set(links.split(/\s+/).filter((l) => /^https?:\/\//i.test(l)))].slice(0, 15);
    if (!list.length) { setNotes(["Paste at least one link that starts with https://"]); return; }
    setBusy("read"); setDone(null); setNotes([]); setFound([]);
    const all: Found[] = [];
    const problems: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      setProgress(`Reading ${i + 1} of ${list.length}: ${hostOf(list[i])}…`);
      try {
        const out = await call("/api/ops/sweep", { link: list[i] });
        let added = 0;
        for (const it of out.items as { draft: Draft; duplicate?: Found["duplicate"]; image?: string; sharedLink: boolean }[]) {
          const k = `${it.draft.date}|${it.draft.title.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
          if (seen.has(k)) continue; // the same event on two of the pages
          seen.add(k); added++;
          all.push({ key: k, from: list[i], draft: it.draft, duplicate: it.duplicate, image: it.image, sharedLink: it.sharedLink, checked: !it.duplicate });
        }
        if (!added) problems.push(`${hostOf(list[i])}: no upcoming events found. Try Quick add with a screenshot.`);
      } catch (e) { problems.push(`${hostOf(list[i])}: ${e instanceof Error ? e.message : "couldn't be read."}`); }
      setFound([...all].sort((a, b) => (a.draft.date + a.draft.start_time).localeCompare(b.draft.date + b.draft.start_time)));
    }
    setNotes(problems); setProgress(""); setBusy(null);
  };

  const inRange = (f: Found) => {
    if (range === "all") return true;
    const ym = today().slice(0, 7);
    return f.draft.date.slice(0, 7) === (range === "this" ? ym : nextMonth(ym));
  };
  const shown = useMemo(() => found.filter(inRange), [found, range]); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = shown.filter((f) => f.checked && !f.duplicate && f.state !== "added");
  const fresh = shown.filter((f) => !f.duplicate && f.state !== "added");
  const patch = (key: string, p: Partial<Found>) => setFound((fs) => fs.map((f) => (f.key === key ? { ...f, ...p } : f)));

  const addSelected = async () => {
    setBusy("add"); setDone(null);
    let added = 0, listed = 0, failed = 0;
    for (let i = 0; i < selected.length; i++) {
      const f = selected[i];
      setProgress(`Adding ${i + 1} of ${selected.length}…`);
      try {
        const out = await call("/api/ops/events", { ...f.draft, shared_link: f.sharedLink });
        if (out.duplicate) { listed++; patch(f.key, { state: "listed", checked: false }); } else { added++; patch(f.key, { state: "added", checked: false }); }
      } catch (e) { failed++; patch(f.key, { state: "failed", error: e instanceof Error ? e.message : "Couldn't add." }); }
    }
    setProgress(""); setBusy(null);
    setDone(`Added ${added}${listed ? `, ${listed} were already listed` : ""}${failed ? `, ${failed} failed (see below)` : ""}.`);
  };

  const groups = shown.reduce<Record<string, Found[]>>((g, f) => ((g[f.draft.date] ??= []).push(f), g), {});

  return (
    <section className="mt-6 rounded-2xl border border-line bg-card">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between px-5 py-4 text-left">
        <span><span className="block text-lg font-semibold">Month sweep</span><span className="text-sm text-bark">Paste several links or an events page, then add a whole month at once</span></span>
        <span className="text-xl text-bark" aria-hidden>{open ? "–" : "+"}</span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-line px-5 py-5">
          {done && <p role="status" className="rounded-xl bg-moss-50 px-4 py-3 text-sm font-medium text-forest">{done}</p>}
          <label className="block text-sm font-semibold text-ink">Links, one per line (up to 15)
            <textarea value={links} onChange={(e) => setLinks(e.target.value)} rows={4} inputMode="url" placeholder={"https://…  (an organizer's events page, a calendar, or a single event)"} className={`${input} mt-1 font-normal`} />
          </label>
          <button onClick={() => void sweep()} disabled={busy !== null || !links.trim()} className="rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-cream hover:bg-forest-700 disabled:opacity-50">{busy === "read" ? "Reading…" : "Find events"}</button>
          {progress && <p role="status" className="text-sm text-bark">{progress}</p>}
          {notes.map((n) => <p key={n} role="alert" className="rounded-xl bg-clay-50 px-4 py-3 text-sm font-medium text-clay-700">{n}</p>)}
          <p className="text-xs text-bark">Instagram, Facebook and LinkedIn pages usually can&apos;t be read. Use Quick add with a caption or screenshot for those. Photos come from each event&apos;s own page and are credited to the organizer.</p>

          {found.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-bark"><span className="font-semibold text-ink">{found.length}</span> found · <span className="font-semibold text-ink">{found.filter((f) => f.duplicate).length}</span> already listed</p>
                <label className="text-sm font-semibold text-ink">Show{" "}
                  <select value={range} onChange={(e) => setRange(e.target.value as typeof range)} className="rounded-xl border border-line bg-white px-2 py-1.5 text-sm font-normal">
                    <option value="all">All upcoming</option><option value="this">This month</option><option value="next">Next month</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap gap-3 text-sm">
                <button onClick={() => setFound((fs) => fs.map((f) => (inRange(f) && !f.duplicate && f.state !== "added" ? { ...f, checked: true } : f)))} className="font-semibold text-clay-700 hover:underline">Select all new</button>
                <button onClick={() => setFound((fs) => fs.map((f) => (inRange(f) ? { ...f, checked: false } : f)))} className="font-semibold text-clay-700 hover:underline">Clear</button>
              </div>

              {Object.entries(groups).map(([date, rows]) => (
                <div key={date}>
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-bark">{nice(date)}</h3>
                  <ul className="mt-2 space-y-2">
                    {rows.map((f) => (
                      <li key={f.key} className={`flex gap-3 rounded-xl border border-line bg-white p-3 ${f.duplicate || f.state === "added" ? "opacity-60" : ""}`}>
                        <input type="checkbox" aria-label={`Add ${f.draft.title}`} checked={f.checked} disabled={!!f.duplicate || f.state === "added" || busy !== null} onChange={(e) => patch(f.key, { checked: e.target.checked })} className="mt-1 h-5 w-5 shrink-0 accent-forest" />
                        {f.image && <EventPhoto src={f.image} alt="" className="h-16 w-24 shrink-0 rounded-lg" />}
                        <div className="min-w-0 flex-1 text-sm">
                          <p className="font-semibold text-ink">{f.draft.title}</p>
                          <p className="text-bark">{clock(f.draft.start_time)}{f.draft.end_time && f.draft.end_time !== f.draft.start_time ? `–${clock(f.draft.end_time)}` : ""} · {f.draft.venue || "Venue not stated"}{f.draft.price ? ` · ${f.draft.price}` : ""}</p>
                          {f.duplicate && <p className="font-medium text-forest">Already listed</p>}
                          {f.state === "added" && <p className="font-medium text-forest">Added</p>}
                          {f.state === "listed" && <p className="font-medium text-forest">Was already listed</p>}
                          {f.state === "failed" && <p role="alert" className="font-medium text-clay-700">{f.error}</p>}
                          {f.sharedLink && !f.duplicate && <p className="text-xs text-bark">No page of its own was found, so it links to {hostOf(f.from)} and has no photo.</p>}
                          {!f.duplicate && f.state !== "added" && (
                            <select aria-label="Category" value={f.draft.category} onChange={(e) => patch(f.key, { draft: { ...f.draft, category: e.target.value } })} className="mt-1.5 rounded-lg border border-line bg-white px-2 py-1 text-xs">{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}

              <button onClick={() => void addSelected()} disabled={busy !== null || selected.length === 0} className="rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-cream hover:bg-forest-700 disabled:opacity-50">
                {busy === "add" ? "Adding…" : `Add ${selected.length} selected`}
              </button>
              {fresh.length === 0 && <p className="text-sm text-bark">Nothing new to add in this view.</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
