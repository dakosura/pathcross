"use client";
import { useState } from "react";

interface Row { key: string; title: string; organizer: string; when: string; image: string | null; custom: boolean }

/** Shrinks a phone photo or screenshot before it is sent. */
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const src = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(src);
      resolve(c.toDataURL("image/jpeg", 0.85).split(",")[1]);
    };
    img.onerror = () => { URL.revokeObjectURL(src); reject(new Error("Couldn't read that image.")); };
    img.src = src;
  });
}

/** Owner tool: replace the picture on any upcoming event or activity. */
export function EventPhotos({ token }: { token: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function call(method: string, body?: unknown) {
    const res = await fetch("/api/ops/photos", { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.message ?? (out.error === "signed-out" ? "Your sign-in expired. Reload the page." : "Something went wrong."));
    return out;
  }
  async function run(key: string, task: () => Promise<void>) {
    setBusy(key); setError(null);
    try { await task(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); }
    setBusy(null);
  }
  const load = async () => setRows((await call("GET")).events);
  const shown = rows?.filter((r) => `${r.title} ${r.organizer}`.toLowerCase().includes(filter.toLowerCase()));

  return (
    <section id="photos" className="rounded-2xl border border-line bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Event photos</h2>
          <p className="mt-0.5 text-xs text-bark">Upload a photo or screenshot for any event. Tall pictures look best.</p>
        </div>
        <button type="button" onClick={() => { setOpen(!open); if (!open && !rows) void run("load", load); }} className="shrink-0 rounded-full bg-forest px-4 py-2 text-sm font-semibold text-cream">{open ? "Close" : "Open"}</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-clay-700">{error}</p>}
      {open && (
        <div className="mt-4 space-y-3">
          {!rows && busy === "load" && <p className="text-sm text-bark">Loading…</p>}
          {rows && <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search events" aria-label="Search events" className="w-full rounded-full border border-line bg-white px-4 py-2 text-sm outline-none focus:border-moss" />}
          {shown?.map((r) => (
            <div key={r.key} className="flex items-center gap-3 border-t border-line pt-3">
              {r.image
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={r.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-20 w-20 shrink-0 rounded-lg bg-sand object-cover" />
                : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-lg bg-sand text-xs text-bark">No photo</span>}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{r.title}</p>
                <p className="truncate text-xs text-bark">{r.when} · {r.organizer}</p>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-semibold">
                  <label className="cursor-pointer rounded-full bg-moss-50 px-3 py-1.5 text-forest">
                    {busy === r.key ? "Saving…" : r.image ? "Change photo" : "Add photo"}
                    <input
                      type="file" accept="image/*" className="sr-only" disabled={busy !== null}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void run(r.key, async () => { await call("POST", { key: r.key, data: await shrink(file) }); await load(); });
                      }}
                    />
                  </label>
                  {r.custom && <button type="button" disabled={busy !== null} onClick={() => void run(r.key, async () => { await call("DELETE", { key: r.key }); await load(); })} className="text-clay-700 underline">Undo my photo</button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
