import React, { useEffect, useState } from "react";
import { Star, Store } from "lucide-react";

const DEFAULT_HOTEL_IMAGE = "/hotel-default(1).webp";

/**
 * Hotel photo with a shared default image when no hotel photo is available.
 * Falls back to the designed icon only if both images fail to load.
 */
export function HotelImage({ src, size = 40 }: { src?: string | null; size?: number }) {
  const [imageSrc, setImageSrc] = useState<string | null>(src || DEFAULT_HOTEL_IMAGE);

  useEffect(() => {
    setImageSrc(src || DEFAULT_HOTEL_IMAGE);
  }, [src]);

  if (!imageSrc) {
    return (
      <span className="ob-media-fallback" aria-hidden="true">
        <Store size={size} />
      </span>
    );
  }

  return (
    <img
      src={imageSrc}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => {
        if (imageSrc !== DEFAULT_HOTEL_IMAGE) {
          setImageSrc(DEFAULT_HOTEL_IMAGE);
        } else {
          setImageSrc(null);
        }
      }}
    />
  );
}

/** "4.3 (12 reviews)" or "New — no reviews yet". Only ever shows what the API returned. */
export function RatingLine({
  average,
  count,
  surface = "cream",
}: {
  average?: string | number | null;
  count?: number | null;
  surface?: "cream" | "dark";
}) {
  const n = Number(count ?? 0);
  const avg = Number(average);
  if (!n || !Number.isFinite(avg) || avg <= 0) {
    return (
      <span className="ob-rating" data-surface={surface}>
        No reviews yet
      </span>
    );
  }
  return (
    <span className="ob-rating" data-surface={surface} aria-label={`Rated ${avg.toFixed(1)} out of 5 from ${n} ${n === 1 ? "review" : "reviews"}`}>
      <Star size={14} aria-hidden="true" />
      <b>{avg.toFixed(1)}</b>
      <span aria-hidden="true">
        ({n} {n === 1 ? "review" : "reviews"})
      </span>
    </span>
  );
}
