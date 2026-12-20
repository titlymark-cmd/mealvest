import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Heart, LocateFixed, MapPin, Search, SlidersHorizontal, Star, Store, X } from "lucide-react";
import { PublicShell } from "../../components/public/PublicShell";
import logo from "../../assets/mealvest-logo.png";
import { HotelImage } from "../../components/public/HotelCard";
import { Hotel } from "../../services/hotelsApi";
import { loadPublicHotels } from "../../services/publicHotels";
import "../../styles/hotels-discovery.css";

type SavedLocation = { lat: number | null; lng: number | null; town: string; county?: string; ts?: number };
type Filter = "all" | "nearest" | "top";

function readLocation(): SavedLocation | null {
  try {
    const raw = localStorage.getItem("mealvest_location");
    if (!raw) return null;
    const value = JSON.parse(raw) as SavedLocation;
    return value && typeof value.town === "string" ? value : null;
  } catch { return null; }
}
function distanceKm(a: SavedLocation, hotel: Hotel): number | null {
  if (a.lat == null || a.lng == null || hotel.latitude == null || hotel.longitude == null) return null;
  const rad = (n: number) => n * Math.PI / 180;
  const dLat = rad(hotel.latitude - a.lat), dLng = rad(hotel.longitude - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(hotel.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

export default function PublicHotelsPage() {
  const [hotels, setHotels] = useState<Hotel[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [location, setLocation] = useState<SavedLocation | null>(() => readLocation());
  const [locating, setLocating] = useState(false);
  const [saved, setSaved] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem("mealvest_saved_hotels") || "[]"); } catch { return []; }
  });

  useEffect(() => { document.title = "Hotels near you — MEALVEST"; }, []);
  const load = useCallback((force = false) => {
    setError(false);
    setHotels(null);
    loadPublicHotels(force).then(setHotels).catch(() => setError(true));
  }, []);
  useEffect(() => load(), [load]);

  useEffect(() => {
    const root = document.querySelector(".mvp-root") as HTMLElement | null;
    const watermark = document.querySelector(".mvhotel-watermark") as HTMLElement | null;
    if (!root || !watermark || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const updateWatermark = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const progress = Math.min(root.scrollTop / 420, 1);
        watermark.style.opacity = String(0.34 - progress * 0.23);
        watermark.style.filter = "brightness(" + (1.15 - progress * 0.4) + ") saturate(1.15)";
        watermark.style.transform = "translateY(" + (root.scrollTop * 0.12) + "px)";
      });
    };
    root.addEventListener("scroll", updateWatermark, { passive: true });
    updateWatermark();
    const nodes = Array.from(root.querySelectorAll<HTMLElement>(".mvhotel-reveal"));
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) {
        (entry.target as HTMLElement).classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    }), { root, threshold: 0.08 });
    nodes.forEach((node) => observer.observe(node));
    return () => { observer.disconnect(); root.removeEventListener("scroll", updateWatermark); cancelAnimationFrame(frame); };
  }, [hotels, query, filter]);

  const shown = useMemo(() => {
    if (!hotels) return [];
    const q = query.trim().toLowerCase();
    const matches = hotels.filter((hotel) => [hotel.name, hotel.location, hotel.description].some((part) => (part || "").toLowerCase().includes(q)));
    if (filter === "top") return [...matches].sort((a, b) => Number(b.average_rating || 0) - Number(a.average_rating || 0));
    if (filter === "nearest" && location?.lat != null && location.lng != null) {
      return [...matches].sort((a, b) => {
        const da = distanceKm(location, a), db = distanceKm(location, b);
        return (da ?? Number.POSITIVE_INFINITY) - (db ?? Number.POSITIVE_INFINITY);
      });
    }
    return matches;
  }, [hotels, query, filter, location]);

  const locate = () => {
    if (!navigator.geolocation || locating) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      let town = "Near you", county = "Kenya";
      try {
        const response = await fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=" + coords.latitude + "&longitude=" + coords.longitude + "&localityLanguage=en");
        if (response.ok) {
          const data = await response.json();
          town = data.city || data.locality || town;
          county = data.principalSubdivision || county;
        }
      } catch { /* Coordinates remain useful without reverse geocoding. */ }
      const next = { lat: coords.latitude, lng: coords.longitude, town, county, ts: Date.now() };
      setLocation(next);
      try { localStorage.setItem("mealvest_location", JSON.stringify(next)); } catch {}
      setLocating(false);
    }, () => setLocating(false), { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
  };

  const toggleSaved = (id: string) => setSaved((current) => {
    const next = current.includes(id) ? current.filter((value) => value !== id) : [...current, id];
    try { localStorage.setItem("mealvest_saved_hotels", JSON.stringify(next)); } catch {}
    return next;
  });

  return (
    <PublicShell>
      <div className="mvhotel-page">
        <section className="mvhotel-hero" aria-labelledby="mvhotel-title">
          <div className="mvhotel-hero-top">
            <div className="mvhotel-kicker">MEALVEST · HOTEL DISCOVERY</div>
            <button type="button" className="mvhotel-location" onClick={locate} aria-label="Use your current location">
              <MapPin size={16} />
              <span>{locating ? "Locating..." : location ? location.town + ", KE" : "Set location"}</span>
              <LocateFixed size={15} className="mvhotel-gps" />
            </button>
          </div>
          <div className="mvhotel-watermark" aria-hidden="true"><img src={logo} alt="" /></div>
          <h1 id="mvhotel-title" className="mvhotel-title"><span>Where you</span><em>can eat.</em></h1>
          <div className="mvhotel-underline" />
          <p className="mvhotel-subtitle">Participating hotels near you, sorted by distance.</p>
        </section>

        <section className="mvhotel-controls" aria-label="Search and filter hotels">
          <div className="mvhotel-search">
            <Search size={19} aria-hidden="true" />
            <label className="mvhotel-sr" htmlFor="mvhotel-search">Search hotels or area</label>
            <input id="mvhotel-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search hotels or area" type="search" autoComplete="off" />
            {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}><X size={17} /></button>}
            <span className="mvhotel-filter-icon" aria-hidden="true"><SlidersHorizontal size={17} /></span>
          </div>
          <div className="mvhotel-chips" role="group" aria-label="Hotel filters">
            <button className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")} type="button">All</button>
            <button className={filter === "nearest" ? "active" : ""} onClick={() => setFilter("nearest")} type="button" disabled={location?.lat == null || location?.lng == null} title={location?.lat == null || location?.lng == null ? "Set GPS location to sort by distance" : "Sort by distance"}>Nearest</button>
            <button className={filter === "top" ? "active" : ""} onClick={() => setFilter("top")} type="button">Top rated</button>
            <button type="button" disabled title="Daily plan pricing is not included in the current public hotel listing">Under KSh 250</button>
            <button type="button" disabled title="Opening hours are not included in the current public hotel listing">Open now</button>
          </div>
          {location?.lat == null && <p className="mvhotel-location-hint">Turn on location to see distances and find the nearest hotels.</p>}
          {hotels && hotels.length > 0 && <p className="mvhotel-count" role="status">{shown.length} {shown.length === 1 ? "hotel" : "hotels"} to explore</p>}
        </section>

        {hotels === null && !error && <div className="mvhotel-list" aria-busy="true" aria-label="Loading hotels">
          {[0, 1, 2].map((i) => <div className="mvhotel-skeleton" key={i}><div /><section><i /><i /><i /></section></div>)}
        </div>}

        {error && <div className="mvhotel-state" role="alert"><Store size={30} /><h2>We couldn’t load the hotels</h2><p>Check your connection and try again.</p><button type="button" onClick={() => load(true)}>Try again <ArrowRight size={16} /></button></div>}

        {hotels && hotels.length === 0 && <div className="mvhotel-state"><Store size={30} /><h2>No hotels here yet</h2><p>Participating hotels will appear here as they join MealVest.</p><button type="button" onClick={locate}>Change location <ArrowRight size={16} /></button></div>}

        {hotels && hotels.length > 0 && shown.length === 0 && <div className="mvhotel-state"><Search size={30} /><h2>No hotels match your search</h2><p>Try another hotel name or area.</p><button type="button" onClick={() => { setQuery(""); setFilter("all"); }}>Clear filters <ArrowRight size={16} /></button></div>}

        {shown.length > 0 && <div className="mvhotel-list">
          {shown.map((hotel, index) => {
            const distance = location ? distanceKm(location, hotel) : null;
            const rating = hotel.average_rating == null ? null : Number(hotel.average_rating);
            return <article className="mvhotel-card mvhotel-reveal" key={hotel.id} style={{ ["--reveal-index" as string]: Math.min(index, 8) } as React.CSSProperties}>
              <div className="mvhotel-photo">
                <HotelImage hotel={hotel} eager={index === 0} />
                <div className="mvhotel-photo-shade" />
                {distance != null && <span className="mvhotel-distance"><MapPin size={13} /> {distance.toFixed(1)} km</span>}
                <span className="mvhotel-partner">● Participating hotel</span>
                <button type="button" className={"mvhotel-heart" + (saved.includes(hotel.id) ? " is-saved" : "")} onClick={() => toggleSaved(hotel.id)} aria-label={saved.includes(hotel.id) ? "Remove saved hotel" : "Save hotel"} aria-pressed={saved.includes(hotel.id)}><Heart size={19} fill={saved.includes(hotel.id) ? "currentColor" : "none"} /></button>
              </div>
              <div className="mvhotel-card-body">
                <h2>{hotel.name}</h2>
                <div className="mvhotel-meta">
                  {rating != null && Number.isFinite(rating) && <span className="mvhotel-rating"><Star size={14} fill="currentColor" /> {rating.toFixed(1)} <span>({hotel.review_count ?? 0} reviews)</span></span>}
                  {hotel.location && <span className="mvhotel-area"><MapPin size={13} /> {hotel.location}</span>}
                </div>
                <div className="mvhotel-tags"><span>Hotel partner</span><span>Explore menu</span></div>
                <div className="mvhotel-card-footer">
                  <div><small>Discover meals</small><strong>View hotel menu</strong></div>
                  <Link to={"/hotels/" + hotel.id} className="mvhotel-view">View menu <span><ArrowRight size={17} /></span></Link>
                </div>
              </div>
            </article>;
          })}
        </div>}
      </div>
    </PublicShell>
  );
}
