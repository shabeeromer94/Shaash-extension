/**
 * Meta (Facebook) Pixel helpers. The pixel/dataset ID is public — it's
 * visible in the page source of any site that uses it — so it's fine to
 * keep a default here. Override it with NEXT_PUBLIC_META_PIXEL_ID in Vercel
 * if you ever switch to a different dataset.
 */
export const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID || "1094152490296529";

type FbqParams = Record<string, unknown>;

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
  }
}

/** Fire a standard Meta event. Silently does nothing if the pixel isn't loaded (ad blockers, SSR). */
export function trackPixel(event: string, params?: FbqParams, eventId?: string) {
  if (typeof window === "undefined" || typeof window.fbq !== "function") return;
  if (eventId) {
    window.fbq("track", event, params ?? {}, { eventID: eventId });
  } else if (params) {
    window.fbq("track", event, params);
  } else {
    window.fbq("track", event);
  }
}
