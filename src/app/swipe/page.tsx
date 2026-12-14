import type { Metadata } from "next";
import { SwipeDeck } from "@/components/SwipeDeck";
import { getEvents, getToday } from "@/lib/data";
import { addDays } from "@/lib/recurring";

export const metadata: Metadata = {
  title: "Swipe events",
  description: "Swipe through Honolulu's upcoming networking events and build your shortlist.",
};

/** How far ahead the deck looks. */
const DAYS = 35;

export default async function SwipePage() {
  const [all, today] = await Promise.all([getEvents(), getToday()]);
  const until = addDays(today, DAYS);
  // One-off events only: weekly markets and clubs have no photos of their own.
  const events = all.filter((e) => !e.series_id && !e.placeholder && e.date <= until);
  return <SwipeDeck events={events} />;
}
