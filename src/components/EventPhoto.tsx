"use client";

/**
 * An event's photo, as chosen by its organizer. A plain <img> because the
 * pictures live on the organizer's own host; it hides itself if the link breaks.
 */
export function EventPhoto({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={(e) => { e.currentTarget.style.display = "none"; }}
      className={`bg-sand object-cover ${className}`}
    />
  );
}
