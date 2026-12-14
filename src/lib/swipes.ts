"use client";
import { useCallback, useSyncExternalStore } from "react";

/**
 * What a visitor has swiped on /swipe: the shortlist of events they are
 * considering or going to. Kept in this browser only, and separate from
 * My Network.
 */
export type SwipeAction = "yes" | "no" | "going";
export interface Swipe {
  /** Organizer and title, so one swipe covers every date of a recurring listing */
  key: string;
  action: SwipeAction;
}

const KEY = "pathcross.swipes.v1";
const EMPTY: readonly Swipe[] = [];

let cache: readonly Swipe[] | null = null;
const listeners = new Set<() => void>();

function read() {
  if (cache) return cache;
  cache = EMPTY;
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(v)) cache = v.filter((s): s is Swipe => typeof s?.key === "string" && ["yes", "no", "going"].includes(s?.action));
  } catch {
    /* storage blocked or unreadable: start fresh */
  }
  return cache;
}

function write(next: readonly Swipe[]) {
  cache = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked: lasts until the page closes */ }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

/** `swipes` is null on the server and until the browser's saved list has been read. */
export function useSwipes() {
  const swipes = useSyncExternalStore(subscribe, read, () => null);
  const set = useCallback((next: readonly Swipe[]) => write(next), []);
  return { swipes, set };
}
