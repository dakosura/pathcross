import type { Metadata } from "next";
import { SwipeDeck } from "@/components/SwipeDeck";
import { getEvents, getToday } from "@/lib/data";
import { addDays } from "@/lib/recurring";

export const metadata: Metadata = {
  title: "Swipe events",
  description: "Sign up with your email, then swipe through Honolulu's upcoming networking events and build your shortlist.",
};

/** How far ahead the deck looks. */
const DAYS = 60;

export default async function SwipePage() {
  const [all, today] = await Promise.all([getEvents(), getToday()]);
  const until = addDays(today, DAYS);
  // Dated events first (they have photos), then the weekly clubs and activities.
  const upcoming = all.filter((e) => !e.placeholder && e.date <= until);
  const events = [...upcoming.filter((e) => !e.series_id), ...upcoming.filter((e) => e.series_id)];
  return <SwipeDeck events={events} />;
}
