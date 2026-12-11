"use client";

import { useEffect } from "react";
import { trackPixel } from "@/lib/meta-pixel";

/** Fires Meta's ViewContent once when a product page opens. Renders nothing. */
export function TrackViewContent({ code, name, price }: { code: string; name: string; price: number }) {
  useEffect(() => {
    // Small delay so the base pixel script has a chance to load on a fresh visit from an ad.
    const t = window.setTimeout(() => {
      trackPixel("ViewContent", {
        content_ids: [code],
        content_name: name,
        content_type: "product",
        value: price,
        currency: "INR",
      });
    }, 800);
    return () => window.clearTimeout(t);
  }, [code, name, price]);

  return null;
}
