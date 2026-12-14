/** One chosen photo covers every date of an event with the same organizer and title. */
export const photoKey = (e: { organizer: string; title: string }) => `${e.organizer}|${e.title}`.toLowerCase().slice(0, 500);
