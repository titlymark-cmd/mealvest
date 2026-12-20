import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, MapPin } from "lucide-react";
import { Hotel, MenuItem } from "../../services/hotelsApi";
import { formatKsh } from "../shared/format";
import { RatingBadge } from "../student/HotelReviews";

const DEFAULT_HOTEL_IMAGE = "/hotel-default(1).webp";

/** Keep each hotel's own photo when available; use the shared restaurant photo as the fallback. */
export function HotelImage({ hotel, eager }: { hotel: Pick<Hotel, "name" | "image_url">; eager?: boolean }) {
  const [imageSrc, setImageSrc] = useState<string | null>(hotel.image_url || DEFAULT_HOTEL_IMAGE);

  useEffect(() => {
    setImageSrc(hotel.image_url || DEFAULT_HOTEL_IMAGE);
  }, [hotel.image_url]);

  return (
    <div className="mvp-himg">
      {imageSrc ? (
        <img
          src={imageSrc}
          alt=""
          loading={eager ? "eager" : "lazy"}
          onError={() => {
            if (imageSrc !== DEFAULT_HOTEL_IMAGE) {
              setImageSrc(DEFAULT_HOTEL_IMAGE);
            } else {
              setImageSrc(null);
            }
          }}
        />
      ) : (
        <div className="mvp-himg-fallback" aria-hidden>
          <b>{hotel.name.trim().charAt(0).toUpperCase() || "H"}</b>
        </div>
      )}
    </div>
  );
}

/**
 * Public hotel card. The title is the (single) link and stretches over the
 * whole card, so the card is one big target with one tab stop. Only fields
 * that exist are rendered: no empty rows or "N/A" placeholders.
 */
export function HotelCard({ hotel, preview, distanceKm }: { hotel: Hotel; preview?: MenuItem[]; distanceKm?: number }) {
  return (
    <article className="mvp-hcard">
      <HotelImage hotel={hotel} />
      <div className="mvp-hbody">
        <h3>
          <Link to={`/hotels/${hotel.id}`} className="mvp-hlink">
            {hotel.name}
          </Link>
        </h3>
        {(hotel.location || distanceKm !== undefined) && (
          <div className="mvp-hmeta">
            <MapPin size={14} aria-hidden />
            <span>{distanceKm !== undefined ? distanceKm.toFixed(1) + " km away" : hotel.location}</span>
          </div>
        )}
        <RatingBadge average={hotel.average_rating} count={hotel.review_count} />
        {hotel.description && <p className="mvp-hdesc">{hotel.description}</p>}
        {preview && preview.length > 0 && (
          <ul className="mvp-hpreview" aria-label={`Menu preview for ${hotel.name}`}>
            {preview.map((m) => (
              <li key={m.id}>
                <span>{m.name}</span>
                <span>{formatKsh(m.price)}</span>
              </li>
            ))}
          </ul>
        )}
        <span className="mvp-hgo" aria-hidden>
          View menu <ArrowRight size={15} />
        </span>
      </div>
    </article>
  );
}
