"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { Event } from "@/types";
import { categoryStyle } from "@/lib/categories";
import { formatDate, formatRange } from "@/lib/format";
import { useNetwork } from "@/lib/network";
import { rateEvent, type Rating } from "@/lib/rating";
import { useSwipes, type SwipeAction } from "@/lib/swipes";
import { SaveButton } from "./SaveButton";
import { SignInForm } from "./SignInForm";

interface Item { key: string; event: Event; rating: Rating; more: number }
type Drag = { dx: number; dy: number; tilt: number; w: number; h: number };
/** `speed` is the flick speed in px/ms; 0 for buttons and keys. */
type Flight = { item: Item; action: SwipeAction; y: number; speed: number };

/** Set to true to make visitors sign up by email before they can swipe. */
const REQUIRE_SIGN_UP: boolean = false;

/** Meetup's feed gives a 600px copy of each photo; the original is far sharper on a phone. */
const sharper = (url: string) => url.replace(/(meetupstatic\.com\/photos\/.*\/)600_/, "$1highres_");

const venueLine = (e: Event) => (e.online ? "Online" : e.location.venue === "See event listing" ? "Venue on the event page" : `${e.location.venue} · ${e.city}`);
const whenLine = (e: Event) => `${e.recurrence ?? formatDate(e.date)} · ${formatRange(e.start_time, e.end_time)}`;
const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

const exitTransform = (action: SwipeAction, y = 0) =>
  action === "going" ? "translate(0, -130vh) rotate(-6deg)" : `translate(${action === "yes" ? "" : "-"}130vw, ${y}px) rotate(${action === "yes" ? 28 : -28}deg)`;
const restTransform = (depth: number) => `translateY(${depth * 8}px) scale(${1 - depth * 0.045})`;
/** A flick leaves as fast as it was thrown; a button press is slower so its stamp can be read. */
const flightTime = (speed: number) => (speed ? Math.round(Math.min(420, Math.max(220, 520 / (1 + speed)))) : 480);

/** The organizer's picture, sharpest copy first. Renders nothing if neither link works. */
function Photo({ src, className, onSize }: { src: string; className: string; onSize?: (width: number, height: number) => void }) {
  const [url, setUrl] = useState<string | null>(sharper(src));
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url} alt="" draggable={false} referrerPolicy="no-referrer" className={className}
      onLoad={(e) => onSize?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
      onError={() => setUrl(url !== src ? src : null)}
    />
  );
}

/**
 * The event's picture over a blurred copy of itself. On a card, a tall photo
 * fills the whole face; wide pictures and flyers are shown whole above the text,
 * so their words are never cut off or covered.
 */
function Artwork({ event, card = false }: { event: Event; card?: boolean }) {
  const [fill, setFill] = useState(false);
  // Phone-shaped pictures, and any upright photo the owner uploaded, can safely be cropped to fill.
  const size = (w: number, h: number) => setFill(card && (h / w >= 1.5 || (h > w && Boolean(event.image?.includes("/event-photos/")))));
  const box = card ? (fill ? "inset-0 h-full object-cover" : "inset-x-0 top-28 h-[calc(100%-20.5rem)] object-contain") : "inset-0 h-full object-contain";
  return (
    <div className={`overflow-hidden bg-forest ${card ? "absolute inset-0" : "relative min-h-0 flex-1"}`}>
      {event.image ? (
        <>
          <Photo src={event.image} className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-60 blur-2xl" />
          <Photo src={event.image} onSize={size} className={`pointer-events-none absolute w-full ${box}`} />
        </>
      ) : (
        <p style={{ backgroundColor: categoryStyle[event.category].hex }} className={`absolute inset-0 grid place-content-center gap-2 p-8 text-center font-display text-3xl text-cream ${card ? "pb-56" : ""}`}>
          {event.category}
          {event.recurrence && <span className="font-sans text-sm font-semibold uppercase tracking-[0.18em] opacity-80">{event.recurrence}</span>}
        </p>
      )}
    </div>
  );
}

function Stamp({ show, className, children }: { show: number; className: string; children: ReactNode }) {
  return (
    <span style={{ opacity: show }} className={`pointer-events-none absolute z-10 rounded-xl border-4 border-current bg-black/55 px-3 py-1 text-2xl font-black tracking-wider ${className}`}>
      {children}
    </span>
  );
}

export function SwipeDeck({ events }: { events: Event[] }) {
  const { swipes, set } = useSwipes();
  const net = useNetwork();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [leaving, setLeaving] = useState<Flight[]>([]);
  const [returning, setReturning] = useState<{ key: string; action: SwipeAction } | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const gesture = useRef<{ id: number; x: number; y: number; moved: boolean; trail: { x: number; y: number; t: number }[] } | null>(null);

  // One card per organizer and title; `events` arrives soonest first.
  const byKey = new Map<string, Item>();
  for (const event of events) {
    const key = `${event.organizer}|${event.title}`;
    const seen = byKey.get(key);
    if (seen) { if (event.date !== seen.event.date) seen.more++; }
    else byKey.set(key, { key, event, rating: rateEvent(event, net.profile), more: 0 });
  }
  const items = [...byKey.values()];
  const history = (swipes ?? []).filter((s) => byKey.has(s.key));
  const done = new Set(history.map((s) => s.key));
  const remaining = items.filter((i) => !done.has(i.key));
  const shortlist = history.filter((s) => s.action !== "no").map((s) => ({ ...s, item: byKey.get(s.key)! }))
    .sort((a, b) => a.item.event.date.localeCompare(b.item.event.date));
  const sections = [
    { title: "Going", note: "Events you marked “I’m going”.", list: shortlist.filter((s) => s.action === "going") },
    { title: "Interested", note: "Events you’re considering.", list: shortlist.filter((s) => s.action === "yes") },
  ];
  const mark = (key: string, action: SwipeAction) => set((swipes ?? []).map((s) => (s.key === key ? { key, action } : s)));
  // Any date of a recurring listing counts.
  const inNetwork = (key: string) => events.some((e) => `${e.organizer}|${e.title}` === key && net.has("events", e.id));
  const ready = swipes !== null && net.status === "ready";
  const canSwipe = ready && (!REQUIRE_SIGN_UP || Boolean(net.user));

  function decide(action: SwipeAction, y = 40, speed = 0) {
    const item = remaining[0];
    if (!canSwipe || !item) return;
    // Swipes only feed the shortlist. My Network changes only when the person adds something there.
    set([...(swipes ?? []), { key: item.key, action }]);
    setDrag(null);
    setReturning(null);
    setLeaving((l) => [...l, { item, action, y, speed }]);
    setTimeout(() => setLeaving((l) => l.filter((f) => f.item.key !== item.key)), flightTime(speed) + 40);
    navigator.vibrate?.(action === "no" ? 10 : 20);
  }

  function undo() {
    const last = history.at(-1);
    if (!canSwipe || !last) return;
    set((swipes ?? []).filter((s) => s.key !== last.key));
    setLeaving((l) => l.filter((f) => f.item.key !== last.key));
    setReturning({ key: last.key, action: last.action });
  }

  // Lock the page behind the deck, and offer arrow keys on a computer.
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = before; };
  }, []);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (net.promptOpen || e.repeat) return;
      if (e.key === "Escape") { setDetail(null); setListOpen(false); return; }
      if (detail || listOpen) return;
      const run = { ArrowLeft: () => decide("no"), ArrowRight: () => decide("yes"), ArrowUp: () => decide("going"), Backspace: undo }[e.key];
      if (run) { e.preventDefault(); run(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function down(e: PointerEvent<HTMLElement>) {
    if (gesture.current || e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, trail: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }] };
    // Grabbing the lower half tilts the card the other way, as dating apps do.
    setDrag({ dx: 0, dy: 0, tilt: e.clientY - r.top > r.height / 2 ? -1 : 1, w: r.width, h: r.height });
  }
  function move(e: PointerEvent<HTMLElement>) {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (Math.hypot(dx, dy) > 8) g.moved = true;
    g.trail.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    while (g.trail.length > 2 && e.timeStamp - g.trail[0].t > 100) g.trail.shift();
    const past = (x: number, y: number, d: Drag) => (-y > Math.abs(x) ? -y > d.h * 0.2 : Math.abs(x) > d.w * 0.26);
    if (drag && past(dx, dy, drag) && !past(drag.dx, drag.dy, drag)) navigator.vibrate?.(8);
    setDrag((d) => d && { ...d, dx, dy });
  }
  function up(e: PointerEvent<HTMLElement>, cancelled = false) {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    gesture.current = null;
    const d = drag;
    setDrag(null);
    if (cancelled || !d) return;
    if (!g.moved) return setDetail(remaining[0]?.key ?? null);
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    // Speed over the last 100ms, so a quick flick counts even when short.
    const from = g.trail[0], dt = Math.max(16, e.timeStamp - from.t);
    const vx = (e.clientX - from.x) / dt, vy = (e.clientY - from.y) / dt;
    if (-dy > Math.abs(dx)) {
      if (-dy > d.h * 0.2 || (vy < -0.7 && -dy > 40)) decide("going", 0, Math.abs(vy));
      return;
    }
    const flicked = Math.abs(vx) > 0.4 && Math.abs(dx) > 30 && Math.sign(vx) === Math.sign(dx);
    const flickedBack = Math.abs(vx) > 0.3 && Math.sign(vx) !== Math.sign(dx);
    if ((Math.abs(dx) > d.w * 0.26 && !flickedBack) || flicked) decide(dx > 0 ? "yes" : "no", dy * 1.6, Math.abs(vx));
  }

  // Cards to draw: ones still flying away, then the top three of the deck.
  const stack = [
    ...remaining.slice(0, 3).map((item, depth) => ({ item, depth, flight: undefined as Flight | undefined })),
    ...leaving.filter((f) => !remaining.some((i) => i.key === f.item.key)).map((flight) => ({ item: flight.item, depth: 0, flight })),
  ].sort((a, b) => a.item.key.localeCompare(b.item.key)); // stable DOM order, so transitions survive
  const upShare = drag && -drag.dy > Math.abs(drag.dx);
  const pull = drag ? Math.min(1, Math.hypot(drag.dx, drag.dy) / (drag.w * 0.4)) : 0;
  const open = detail ? byKey.get(detail) : undefined;
  const lean = {
    yes: drag && !upShare ? Math.min(1, Math.max(0, drag.dx / (drag.w * 0.26))) : 0,
    no: drag && !upShare ? Math.min(1, Math.max(0, -drag.dx / (drag.w * 0.26))) : 0,
    going: drag && upShare ? Math.min(1, -drag.dy / (drag.h * 0.2)) : 0,
  };

  // While a card is up, the top bar floats on the photo in white.
  const onCard = canSwipe && remaining.length > 0;

  if (REQUIRE_SIGN_UP && ready && !net.user) return <SignUpGate preview={items[0]} count={items.length} />;

  return (
    <div className="fixed inset-x-0 top-0 z-[35] flex h-[100dvh] justify-center overflow-hidden bg-sand">
      <div className="relative flex h-full w-full max-w-[430px] flex-col bg-cream pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
        <header className={`pointer-events-none absolute inset-x-0 top-0 z-20 px-3.5 pt-[calc(env(safe-area-inset-top)+0.6rem)] ${onCard ? "text-white [text-shadow:0_1px_6px_rgba(0,0,0,0.6)]" : "text-ink"}`}>
          <div className={`h-[3px] overflow-hidden rounded-full ${onCard ? "bg-white/35" : "bg-line"}`}>
            <div className={`h-full transition-[width] duration-300 ${onCard ? "bg-white" : "bg-forest"}`} style={{ width: `${items.length ? (history.length / items.length) * 100 : 0}%` }} />
          </div>
          <div className="mt-2 flex items-center justify-between">
            <Link href="/" className="pointer-events-auto font-display text-lg font-semibold">Path<span className={onCard ? "text-[#f0b98c]" : "text-clay-700"}>Cross</span></Link>
            <button type="button" onClick={() => setListOpen(true)} className="pointer-events-auto flex h-11 items-center gap-1.5 rounded-full bg-card px-3.5 text-sm font-bold text-ink shadow-md transition [text-shadow:none] active:scale-95">
              Shortlist <span key={shortlist.length} className="swipe-bump grid h-5 min-w-5 place-items-center rounded-full bg-forest px-1 text-xs text-cream">{shortlist.length}</span>
            </button>
          </div>
        </header>

        <div className="relative mx-1 mt-1 min-h-0 flex-1">
          {canSwipe && stack.map(({ item, depth, flight }) => {
            const { event, rating, key, more } = item;
            const top = !flight && depth === 0;
            const style: CSSProperties & { "--from"?: string } = flight
              ? { transform: exitTransform(flight.action, flight.y), zIndex: 10, pointerEvents: "none" }
              : {
                  transform: top ? (drag ? `translate(${drag.dx}px, ${drag.dy}px) rotate(${(drag.dx / drag.w) * 18 * drag.tilt}deg)` : restTransform(0)) : restTransform(depth - pull),
                  zIndex: 3 - depth,
                  pointerEvents: depth ? "none" : undefined,
                };
            if (drag && !flight) style.transition = "none";
            if (returning?.key === key) style["--from"] = exitTransform(returning.action);
            if (flight) style.transition = `transform ${flightTime(flight.speed)}ms ${flight.speed ? "cubic-bezier(.2,.6,.4,1)" : "cubic-bezier(.45,.05,.6,.9)"}`;
            const yes = flight ? Number(flight.action === "yes") : top ? lean.yes : 0;
            const no = flight ? Number(flight.action === "no") : top ? lean.no : 0;
            const going = flight ? Number(flight.action === "going") : top ? lean.going : 0;
            return (
              <article
                key={key}
                style={style}
                onPointerDown={top ? down : undefined}
                onPointerMove={top ? move : undefined}
                onPointerUp={top ? (e) => up(e) : undefined}
                onPointerCancel={top ? (e) => up(e, true) : undefined}
                onAnimationEnd={() => setReturning(null)}
                className={`swipe-card absolute inset-x-0 bottom-2.5 top-0 touch-none select-none overflow-hidden [-webkit-touch-callout:none] rounded-[18px] bg-ink text-white shadow-xl ${returning?.key === key ? "swipe-return" : ""}`}
              >
                <Artwork event={event} card />
                <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/70 to-transparent" />
                <span className="absolute left-3.5 top-[4.5rem] rounded-full bg-black/60 px-3 py-1.5 text-xs font-bold backdrop-blur">{event.category}</span>
                <Stamp show={yes} className="left-4 top-32 -rotate-[14deg] text-[#3ddc84]">INTERESTED</Stamp>
                <Stamp show={no} className="right-4 top-32 rotate-[14deg] text-[#ff6b74]">PASS</Stamp>
                <Stamp show={going} className="left-1/2 top-1/3 -translate-x-1/2 whitespace-nowrap text-[#6fd0ff]">GOING</Stamp>
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black via-black/80 to-transparent px-4 pb-4 pt-14 [text-shadow:0_1px_6px_rgba(0,0,0,0.6)]">
                  <h2 className="line-clamp-2 font-display text-[1.75rem] font-semibold leading-[1.12] [@media(max-height:700px)]:text-2xl">{event.title}</h2>
                  <p className="mt-2 text-[0.95rem] font-semibold">{whenLine(event)}{more ? ` · +${more} more` : ""}</p>
                  <p className="truncate text-[0.95rem]">{venueLine(event)}</p>
                  <p className="mt-2 flex items-center gap-2 text-sm font-semibold">
                    <span className="tracking-wider text-[#ffd25a]" aria-label={`${rating.stars} of 5 stars`}>{stars(rating.stars)}</span>
                    <span className="truncate">{rating.summary}</span>
                  </p>
                  <div className="mt-0.5 flex items-center gap-3">
                    <p className="min-w-0 flex-1 truncate text-sm text-white/75">{rating.reasons[0] ?? rating.tip}</p>
                    <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-white/80 font-serif text-sm font-bold italic">i</span>
                  </div>
                </div>
              </article>
            );
          })}
          {canSwipe && !remaining.length && (
            <div className="rise flex h-full flex-col items-center justify-center px-6 pt-16 text-center">
              {items.length ? (
                <>
                  <p className="font-display text-8xl font-semibold text-forest">{shortlist.length}</p>
                  <h2 className="mt-2 text-2xl font-semibold">You liked {shortlist.length} event{shortlist.length === 1 ? "" : "s"}</h2>
                  <p className="mt-2 text-bark">That&apos;s everything for now. New events are added daily.</p>
                  <button type="button" onClick={() => setListOpen(true)} className="mt-6 w-full max-w-xs rounded-full bg-forest py-4 font-bold text-cream">View shortlist</button>
                  <button type="button" onClick={() => { set([]); setReturning(null); }} className="mt-4 text-sm font-semibold text-moss underline">Start over</button>
                </>
              ) : (
                <>
                  <p className="text-bark">No upcoming events right now.</p>
                  <Link href="/events" className="mt-4 font-semibold text-clay-700 underline">Browse all events</Link>
                </>
              )}
            </div>
          )}
        </div>

        <nav className="flex items-center justify-center gap-4 pb-3 pt-0.5" aria-label="Swipe actions">
          <Action label="Undo last swipe" onClick={undo} disabled={!canSwipe || !history.length} size="sm" tone="bg-white text-[#c4880f]">
            <path d="M4 4v6h6M4.5 10a8 8 0 1 1 .7 7" />
          </Action>
          <Action label="Pass" onClick={() => decide("no")} disabled={!canSwipe || !remaining.length} size="lg" lean={lean.no} tone="bg-white text-[#e5484d]">
            <path d="M6 6l12 12M18 6L6 18" />
          </Action>
          <Action label="Interested" onClick={() => decide("yes")} disabled={!canSwipe || !remaining.length} size="xl" lean={lean.yes} tone="bg-[#23a862] text-white">
            <path fill="currentColor" d="M12 20s-8-5-8-11a4.4 4.4 0 0 1 8-2.5A4.4 4.4 0 0 1 20 9c0 6-8 11-8 11z" />
          </Action>
          <Action label="I'm going" onClick={() => decide("going")} disabled={!canSwipe || !remaining.length} size="md" lean={lean.going} tone="bg-white text-[#2f8fc8]">
            <path fill="currentColor" d="M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.3L12 17.1 6.4 20.2l1.2-6.3L3 9.6l6.3-.8z" />
          </Action>
        </nav>

        {listOpen && (
          <Panel title="Your shortlist" onClose={() => setListOpen(false)}>
            <p className="px-4 pb-4 text-sm text-bark">
              Your swipe picks, kept in this browser. This is separate from <Link href="/my-network" className="font-semibold text-clay-700 underline">My Network</Link>, which holds only the clubs and events you add as part of your routine.
            </p>
            {shortlist.length === 0 && <p className="px-8 py-12 text-center text-bark">Nothing here yet. Swipe right on an event you&apos;re considering, or tap the star if you&apos;re going.</p>}
            {sections.map(({ title, note, list }) => list.length > 0 && (
              <section key={title} aria-label={title}>
                <div className="px-4 pb-2">
                  <h2 className="text-xl font-semibold">{title} <span className="text-bark">({list.length})</span></h2>
                  <p className="text-sm text-bark">{note}</p>
                </div>
                {list.map(({ key, action, item }) => (
                  <article key={key} className="mx-3.5 mb-4 overflow-hidden rounded-2xl bg-card shadow-md">
                    <div className="flex h-44 flex-col"><Artwork event={item.event} /></div>
                    <div className="p-4">
                      <p className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider">
                        <span className="text-clay-700">{action === "going" ? "★ Going" : "♥ Interested"}</span>
                        {inNetwork(key) && <span className="rounded-full bg-forest px-2 py-0.5 text-cream">In your My Network</span>}
                      </p>
                      <EventFacts item={item} />
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" aria-pressed={action === "going"} onClick={() => mark(key, action === "going" ? "yes" : "going")} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${action === "going" ? "bg-clay text-white" : "text-clay-700 ring-1 ring-clay/40"}`}>
                          {action === "going" ? "✓ Going" : "★ I’m going"}
                        </button>
                        {!inNetwork(key) && <SaveButton kind="events" id={item.event.id} />}
                        <button type="button" onClick={() => mark(key, "no")} className="px-2 text-xs font-semibold text-bark underline">Remove</button>
                      </div>
                    </div>
                  </article>
                ))}
              </section>
            ))}
          </Panel>
        )}

        {open && (
          <Panel title="Details" onClose={() => setDetail(null)}>
            <div className="flex h-[52vh] flex-col"><Artwork event={open.event} /></div>
            <div className="p-4">
              <EventFacts item={open} />
              <h3 className="mt-5 text-xs font-bold uppercase tracking-wider text-clay-700">Why this rating</h3>
              <ul className="mt-1 list-disc pl-5 text-sm text-bark">{open.rating.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              <h3 className="mt-5 text-xs font-bold uppercase tracking-wider text-clay-700">About</h3>
              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">{open.event.description}</p>
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}

/** Signed-out visitors see what's waiting and the email form; swiping needs an account. */
function SignUpGate({ preview, count }: { preview?: Item; count: number }) {
  return (
    <div className="fixed inset-0 z-[35] overflow-y-auto overscroll-contain bg-sand">
      <div className="mx-auto min-h-full w-full max-w-[430px] bg-cream px-5 pb-48 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
        <Link href="/" className="font-display text-xl font-semibold text-ink">Path<span className="text-clay-700">Cross</span></Link>
        {preview && <div className="mt-4 flex h-44 flex-col overflow-hidden rounded-2xl shadow-md"><Artwork event={preview.event} /></div>}
        <h1 className="mt-5 font-display text-3xl font-semibold leading-tight">Sign up to swipe</h1>
        <p className="mb-5 mt-2 text-bark">{count > 1 ? `${count} upcoming events and activities are waiting. ` : ""}Enter your email and we&apos;ll send you a link. Your picks are saved to your account.</p>
        <SignInForm redirectPath="/swipe" foldAbout />
      </div>
    </div>
  );
}

function EventFacts({ item: { event, rating } }: { item: Item }) {
  return (
    <>
      <h2 className="mt-1 font-display text-xl font-semibold leading-snug">{event.title}</h2>
      <p className="mt-1 text-sm text-bark">{whenLine(event)}<br />{venueLine(event)}<br />{event.organizer}{event.price ? <><br />{event.price}</> : null}</p>
      <p className="mt-1 text-sm text-bark">{stars(rating.stars)} {rating.summary}</p>
      <p className="mt-2 flex gap-4 text-sm font-semibold text-clay-700">
        <Link href={`/events/${event.id}`} className="underline">Event page</Link>
        <a href={event.registration_url ?? event.source_url} target="_blank" rel="noopener noreferrer" className="underline">Organizer&apos;s page</a>
      </p>
    </>
  );
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <section className="rise absolute inset-0 z-20 overflow-y-auto overscroll-contain bg-cream pb-6 pt-[env(safe-area-inset-top)]" aria-label={title}>
      <div className="sticky top-0 z-10 flex items-center justify-between bg-cream px-4 py-3">
        <h1 className="font-display text-2xl font-semibold">{title}</h1>
        <button type="button" onClick={onClose} className="rounded-full bg-card px-3.5 py-2 text-sm font-bold shadow-sm">Back to deck</button>
      </div>
      {children}
    </section>
  );
}

const BUTTON = {
  sm: "h-12 w-12",
  md: "h-14 w-14",
  lg: "h-16 w-16 [@media(max-height:700px)]:h-14 [@media(max-height:700px)]:w-14",
  xl: "h-20 w-20 [@media(max-height:700px)]:h-16 [@media(max-height:700px)]:w-16",
};

/** `lean` (0 to 1) swells the button as the card is dragged toward its choice. */
function Action({ label, onClick, disabled, size, lean = 0, tone, children }: { label: string; onClick: () => void; disabled: boolean; size: keyof typeof BUTTON; lean?: number; tone: string; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled} style={lean ? { transform: `scale(${1 + lean * 0.18})` } : undefined} className={`grid shrink-0 touch-manipulation select-none place-items-center rounded-full shadow-[0_6px_18px_rgba(42,36,25,0.2)] transition duration-150 active:scale-[0.82] disabled:opacity-35 ${BUTTON[size]} ${tone}`}>
      <svg viewBox="0 0 24 24" className="h-1/2 w-1/2" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
    </button>
  );
}
