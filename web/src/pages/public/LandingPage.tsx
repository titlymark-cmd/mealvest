import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import {
  ArrowRight, Building2, CalendarCheck, GraduationCap, PiggyBank, QrCode, RefreshCw, ScanLine, Store, TrendingUp,
  UtensilsCrossed, Wallet, ClipboardList, ShieldCheck, Users, MapPin, ChevronDown, LocateFixed, House, User,
} from "lucide-react";
import { PublicShell } from "../../components/public/PublicShell";
import { HeroPhoto } from "../../components/public/HeroPhoto";
import { DemoShowcase } from "../../components/public/DemoShowcase";
import { HotelCard } from "../../components/public/HotelCard";
import { Hotel, MenuItem } from "../../services/hotelsApi";
import { loadHotelMenuPreview, loadPublicHotels, pickFeatured } from "../../services/publicHotels";

const STEPS = [
  { icon: Store, title: "Discover participating hotels", body: "Browse the hotels that have joined MEALVEST, with their location and ratings." },
  { icon: UtensilsCrossed, title: "Explore the menu", body: "See each hotel’s available meals and prices before you commit to anything." },
  { icon: Wallet, title: "Choose and fund a meal plan", body: "Pick a plan and pay for it in the app. MEALVEST turns it into a daily amount to eat on." },
  { icon: CalendarCheck, title: "Keep your budget in view", body: "Your home screen shows what you can spend today, and you can add a Meal Boost to your plan if you need more." },
  { icon: QrCode, title: "Redeem with a QR meal pass", body: "Order a meal, then show your QR meal pass at the hotel to redeem it." },
];


type SavedMealVestLocation = {
  lat: number | null; lng: number | null; town: string; county: string;
  accuracy: number | null; ts: number;
};
const MANUAL_TOWNS = [
  { town: "Nairobi", county: "Nairobi" }, { town: "Eldoret", county: "Uasin Gishu" },
  { town: "Kisumu", county: "Kisumu" }, { town: "Nakuru", county: "Nakuru" },
  { town: "Mombasa", county: "Mombasa" }, { town: "Kapsabet", county: "Nandi" },
];
function readSavedLocation(): SavedMealVestLocation | null {
  try {
    const raw = localStorage.getItem("mealvest_location");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedMealVestLocation;
    return parsed && typeof parsed.town === "string" && typeof parsed.ts === "number" ? parsed : null;
  } catch { return null; }
}
function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (value: number) => value * Math.PI / 180;
  const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
export default function LandingPage() {
  const [location, setLocation] = useState<SavedMealVestLocation | null>(() => readSavedLocation());
  useEffect(() => { document.title = "MEALVEST — your food money, already planned"; }, []);
  return (
    <PublicShell>
      <Hero location={location} onLocationChange={setLocation} />
      <DemoShowcase />
      <HowItWorks />
      <ParticipatingHotels location={location} />
      <WhyMealvest />
    </PublicShell>
  );
}
function Hero({ location, onLocationChange }: {
  location: SavedMealVestLocation | null;
  onLocationChange: (location: SavedMealVestLocation | null) => void;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [typedHeadline, setTypedHeadline] = useState("");
  const [showFullIntro, setShowFullIntro] = useState(false);

  useEffect(() => {
    const phrase = "already planned.";
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTypedHeadline(phrase);
      return;
    }

    let timer: ReturnType<typeof setTimeout>;
    let index = 0;
    let deleting = false;
    let pauseAfterTyping = false;

    const tick = () => {
      if (!deleting) {
        index += 1;
        setTypedHeadline(phrase.slice(0, index));
        if (index >= phrase.length) {
          pauseAfterTyping = true;
          timer = setTimeout(() => {
            pauseAfterTyping = false;
            deleting = true;
            tick();
          }, 1500);
          return;
        }
        timer = setTimeout(tick, 105);
        return;
      }

      index -= 1;
      setTypedHeadline(phrase.slice(0, Math.max(0, index)));
      if (index <= 0) {
        deleting = false;
        timer = setTimeout(tick, 650);
        return;
      }
      timer = setTimeout(tick, 48);
    };

    timer = setTimeout(tick, 550);
    return () => clearTimeout(timer);
  }, []);
  const [manualOpen, setManualOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<"denied" | "timeout" | "unavailable" | null>(null);
  const [featuredHotel, setFeaturedHotel] = useState<Hotel | null>(null);
  const logoRef = React.useRef<HTMLImageElement>(null);
  useEffect(() => {
    let active = true;
    loadPublicHotels().then((hotels) => {
      if (!active) return;
      if (location?.lat != null && location.lng != null) {
        const located = hotels.filter((hotel) => hotel.latitude != null && hotel.longitude != null);
        located.sort((a, b) =>
          haversineKm(location.lat as number, location.lng as number, a.latitude as number, a.longitude as number) -
          haversineKm(location.lat as number, location.lng as number, b.latitude as number, b.longitude as number)
        );
        setFeaturedHotel(located[0] || pickFeatured(hotels, 1)[0] || null);
      } else setFeaturedHotel(pickFeatured(hotels, 1)[0] || null);
    }).catch(() => {});
    return () => { active = false; };
  }, [location]);
  useEffect(() => {
    const logo = logoRef.current;
    const scroller = logo?.closest(".mvp-root") as HTMLElement | null;
    if (!logo || !scroller || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const progress = Math.min(scroller.scrollTop / 400, 1);
        logo.style.opacity = String(0.28 - progress * 0.18);
        logo.style.filter = "drop-shadow(0 0 60px rgba(255,122,26,.45)) saturate(1.2) brightness(" + (1.15 - progress * 0.45) + ")";
        logo.style.transform = "translateY(" + (scroller.scrollTop * 0.18) + "px) rotate(" + (progress * 4) + "deg)";
      });
    };
    scroller.addEventListener("scroll", update, { passive: true });
    update();
    return () => { scroller.removeEventListener("scroll", update); cancelAnimationFrame(frame); };
  }, []);
  const saveLocation = (next: SavedMealVestLocation) => {
    onLocationChange(next);
    try { localStorage.setItem("mealvest_location", JSON.stringify(next)); } catch {}
    setLocating(false); setLocationError(null); setManualOpen(false); setSheetOpen(false);
  };
  const locateMe = () => {
    if (!navigator.geolocation) { setLocationError("unavailable"); return; }
    setLocating(true); setLocationError(null);
    navigator.geolocation.getCurrentPosition(async (position) => {
      const lat = position.coords.latitude, lng = position.coords.longitude, accuracy = position.coords.accuracy;
      let town = "Near you", county = "Kenya";
      try {
        const response = await fetch("https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=" + lat + "&longitude=" + lng + "&localityLanguage=en");
        if (response.ok) {
          const data = await response.json();
          town = data.city || data.locality || data.localityInfo?.administrative?.[0]?.name || "Near you";
          county = data.principalSubdivision || "Kenya";
        }
      } catch { /* Keep coordinates when reverse geocoding is offline. */ }
      saveLocation({ lat, lng, town, county, accuracy: Math.round(accuracy), ts: Date.now() });
    }, (error) => {
      setLocating(false);
      const reason = error.code === error.PERMISSION_DENIED ? "denied" : error.code === error.TIMEOUT ? "timeout" : "unavailable";
      setLocationError(reason);
      if (reason === "denied" || reason === "unavailable") setManualOpen(true);
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 });
  };
  const townLabel = locating ? "Locating..." : location ? location.town + ", KE" : locationError === "denied" ? "Choose town" : "Set location";
  const distance = location?.lat != null && location.lng != null && featuredHotel?.latitude != null && featuredHotel?.longitude != null
    ? haversineKm(location.lat, location.lng, featuredHotel.latitude, featuredHotel.longitude) : null;
  return (
    <section className="mv-container mvp-hero mvp-hero-new" aria-labelledby="mvp-hero-title">
      <header className="mvp-hero-header">
        <Link to="/" className="mvp-hero-brand" aria-label="MEALVEST home">
          <img src={require("../../assets/mealvest-logo.png")} alt="" /><span>MEALVEST</span>
        </Link>
        <button type="button" className="mvp-location-pill" onClick={() => setSheetOpen(true)} aria-label="Set your location">
          <MapPin size={19} /><span>{townLabel}</span>{location?.lat != null && <b>GPS</b>}<ChevronDown size={16} />
        </button>
      </header>
      <img ref={logoRef} className="mvp-hero-bg-logo" src={require("../../assets/mealvest-logo.png")} alt="" aria-hidden="true" />
      <div className="mvp-hero-copy mvp-hero-content">
        <span className="mvp-eyebrow mvp-hero-eyebrow">✦ Student meal plans</span>
        <h1 id="mvp-hero-title" className="mealvest-title">
          <span className="your-food">Your food</span>
          <span className="money">MONEY</span>
          <span className="already-planned" aria-label="already planned">
            <span aria-hidden="true">{typedHeadline}</span><span className="typewriter-caret" aria-hidden="true" />
          </span>
        </h1>
        <div className={`mvp-hero-description${showFullIntro ? " is-expanded" : ""}`}>
          <p className="mvp-hero-lead">
            Choose a <strong>participating hotel</strong>, fund a meal plan, and MEALVEST turns it into a <strong>daily amount</strong> you can eat on. You redeem each meal with a <strong>QR meal pass</strong>.
            {showFullIntro && <> Your daily budget helps you pace food spending across the plan, while the app keeps your meal activity in one place. Explore participating hotels and their menus before deciding where to eat.</>}
          </p>
          <button
            type="button"
            className="mvp-hero-see-more"
            aria-expanded={showFullIntro}
            onClick={() => setShowFullIntro((current) => !current)}
          >
            <span>{showFullIntro ? "See less" : "See more"}</span>
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
        <div className="mvp-hero-ctas">
          <Link to="/register/student" className="mvp-cta mvp-cta--primary mvp-hero-primary">
            <span>Create student account</span><span className="mvp-hero-arrow"><ArrowRight size={22} aria-hidden /></span>
          </Link>
          <Link to="/hotels" className="mvp-cta mvp-cta--secondary mvp-hero-secondary"><Store size={19} aria-hidden /> Explore hotels</Link>
        </div>
        <div className="mvp-hero-trust" aria-label="MealVest features">
          <span><ShieldCheck size={16} aria-hidden /> Secure M-Pesa payments</span><i aria-hidden />
          <span><QrCode size={16} aria-hidden /> QR meal pass</span><i aria-hidden />
          <span><Wallet size={16} aria-hidden /> Daily budget</span>
        </div>
      </div>
      <div className="mvp-hero-visual">
        <div className="mvp-meal-card mvp-meal-card-back"><span className="mvp-daily-pill">Daily amount</span><strong>KSh 250</strong></div>
        <article className="mvp-meal-card mvp-meal-card-front">
          <div className="mvp-meal-photo"><HeroPhoto /><span className="mvp-plan-pill"><i /> Today's Plan · KSh 250</span><span className="mvp-lunch-pill">LUNCH</span></div>
          <div className="mvp-meal-details">
            <div className="mvp-meal-hotel"><strong>{featuredHotel?.name || "Participating hotel"}</strong>
              <span className="mvp-meal-meta">{featuredHotel?.average_rating ? <b>★ {Number(featuredHotel.average_rating).toFixed(1)}</b> : null}
                {distance != null ? " · " + distance.toFixed(1) + " km away" : featuredHotel?.location ? " · " + featuredHotel.location : ""}
              </span>
            </div>
            <span className="mvp-scan-label"><QrCode size={23} /> Scan to eat</span>
          </div>
          <div className="mvp-meal-progress"><span /><small>KSh 250 / day</small></div>
        </article>
      </div>
      <nav className="mvp-hero-bottomnav" aria-label="Main navigation">
        <NavLink to="/" end><House size={21} /><span>Home</span></NavLink>
        <NavLink to="/hotels"><Store size={21} /><span>Hotels</span></NavLink>
        <NavLink to="/login"><User size={21} /><span>Account</span></NavLink>
      </nav>
      {sheetOpen && (
        <div className="mvp-location-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSheetOpen(false); }}>
          <section className="mvp-location-sheet" role="dialog" aria-modal="true" aria-labelledby="mvp-location-title">
            <div className="mvp-sheet-handle" />
            <div className="mvp-location-heading"><span><MapPin size={23} /></span><div><h2 id="mvp-location-title">Use your real location</h2><p>See participating hotels near you and accurate distances.</p></div></div>
            <div className="mvp-map-visual" aria-hidden="true"><span className="mvp-map-ring ring-one" /><span className="mvp-map-ring ring-two" /><span className="mvp-map-ring ring-three" /><MapPin size={34} /></div>
            <button type="button" className="mvp-cta mvp-cta--primary mvp-location-action" onClick={locateMe} disabled={locating}><LocateFixed size={19} /> {locating ? "Locating..." : "◎ Use my current location"}</button>
            <button type="button" className="mvp-cta mvp-location-manual" onClick={() => setManualOpen((value) => !value)}><Building2 size={18} /> Choose town manually <ChevronDown size={16} /></button>
            {manualOpen && <div className="mvp-town-list">{MANUAL_TOWNS.map((item) => (
              <button key={item.town} type="button" onClick={() => saveLocation({ lat: null, lng: null, town: item.town, county: item.county, accuracy: null, ts: Date.now() })}>
                {item.town}<small>{item.county} County</small>
              </button>
            ))}</div>}
            {location && <div className="mvp-location-success">✓ Detected: <strong>{location.town}, {location.county}</strong>{location.accuracy != null ? " · Accurate to " + location.accuracy + "m" : " · Town selected"} <b>{location.lat != null ? "GPS" : "MANUAL"}</b></div>}
            {locationError && <div className="mvp-location-error" role="alert">
              {locationError === "denied" ? "Location permission was denied. Choose a town manually." : locationError === "timeout" ? "Location timed out. Please try again." : "Location is unavailable. You can choose a town manually."}
              {locationError === "timeout" && <button type="button" onClick={locateMe}>Retry</button>}
            </div>}
            <p className="mvp-location-privacy">Only used to show nearby hotels. Not shared.</p>
            <button type="button" className="mvp-location-close" onClick={() => setSheetOpen(false)}>Close</button>
          </section>
        </div>
      )}
    </section>
  );
}

/** Section A — a vertical stepper (numbered rail), sticky intro on wide screens. */
function HowItWorks() {
  return (
    <section className="mvp-section mvp-desktop-only" aria-labelledby="mvp-how-title">
      <div className="mv-container mvp-how">
        <div className="mvp-how-intro">
          <span className="mvp-eyebrow">How it works</span>
          <h2 id="mvp-how-title" className="mvp-h2">From menu to meal in five steps</h2>
          <p className="mvp-lead">This is the journey a student follows in the app today, from finding a hotel to redeeming a meal.</p>
          <div className="mvp-hero-ctas" style={{ marginTop: 24 }}>
            <Link to="/register/student" className="mvp-cta mvp-cta--primary">Create student account</Link>
            <Link to="/hotels" className="mvp-cta mvp-cta--secondary">Browse hotels</Link>
          </div>
        </div>

        <ol className="mvp-steps">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <li className="mvp-step" key={title}>
              <span className="mvp-step-num" aria-hidden>{i + 1}</span>
              <div className="mvp-step-card">
                <h3><Icon size={18} aria-hidden /> {title}</h3>
                <p>{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Section B — real hotels from the public API; menu preview for the featured few. */
function ParticipatingHotels({ location }: { location: SavedMealVestLocation | null }) {
  const [hotels, setHotels] = useState<Hotel[] | null>(null);
  const [error, setError] = useState(false);
  const [previews, setPreviews] = useState<Record<string, MenuItem[]>>({});
  const shelfRef = React.useRef<HTMLDivElement>(null);
  const shelfPointerX = React.useRef<number | null>(null);
  const shelfFrame = React.useRef<number | null>(null);

  useEffect(() => {
    const shelf = shelfRef.current;
    if (!shelf) return;
    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) return;

    const animate = () => {
      const pointerX = shelfPointerX.current;
      if (pointerX == null) {
        shelfFrame.current = null;
        return;
      }
      const bounds = shelf.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (pointerX - bounds.left) / bounds.width));
      const maxScroll = shelf.scrollWidth - shelf.clientWidth;
      const target = ratio * maxScroll;
      shelf.scrollLeft += (target - shelf.scrollLeft) * 0.075;
      if (Math.abs(target - shelf.scrollLeft) > 0.5) {
        shelfFrame.current = requestAnimationFrame(animate);
      } else {
        shelfFrame.current = null;
      }
    };

    const startMotion = () => {
      if (shelfFrame.current == null) shelfFrame.current = requestAnimationFrame(animate);
    };
    const stopMotion = () => {
      shelfPointerX.current = null;
      if (shelfFrame.current != null) cancelAnimationFrame(shelfFrame.current);
      shelfFrame.current = null;
    };
    const onPointerEnter = (event: PointerEvent) => {
      if (event.pointerType === "mouse") {
        shelfPointerX.current = event.clientX;
        startMotion();
      }
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && shelfPointerX.current != null) {
        shelfPointerX.current = event.clientX;
        startMotion();
      }
    };
    shelf.addEventListener("pointerenter", onPointerEnter);
    shelf.addEventListener("pointermove", onPointerMove);
    shelf.addEventListener("pointerleave", stopMotion);
    return () => {
      shelf.removeEventListener("pointerenter", onPointerEnter);
      shelf.removeEventListener("pointermove", onPointerMove);
      shelf.removeEventListener("pointerleave", stopMotion);
      stopMotion();
    };
  }, []);

  const load = useCallback((force = false) => {
    setError(false);
    setHotels(null);
    loadPublicHotels(force).then(setHotels).catch(() => setError(true));
  }, []);
  useEffect(() => load(), [load]);

  const featured = useMemo(() => {
    if (!hotels) return [];
    if (location?.lat == null || location.lng == null) return pickFeatured(hotels);
    return hotels.map((hotel) => ({
      ...hotel,
      distance_km: hotel.latitude != null && hotel.longitude != null
        ? haversineKm(location.lat as number, location.lng as number, hotel.latitude, hotel.longitude)
        : Number.POSITIVE_INFINITY,
    })).sort((a, b) => a.distance_km - b.distance_km).slice(0, 3);
  }, [hotels, location]);

  useEffect(() => {
    let cancelled = false;
    featured.forEach((h) => {
      loadHotelMenuPreview(h.id)
        .then((items) => !cancelled && setPreviews((p) => ({ ...p, [h.id]: items })))
        .catch(() => {
          /* a missing preview just means a card without one — never fake data */
        });
    });
    return () => {
      cancelled = true;
    };
  }, [featured]);

  return (
    <section className="mvp-section" aria-labelledby="mvp-hotels-title">
      <div className="mv-container">
        <div className="mvp-shelf-head">
          <div>
            <span className="mvp-eyebrow">Participating hotels</span>
            <h2 id="mvp-hotels-title" className="mvp-h2">Where you can eat</h2>
          </div>
          <Link to="/hotels" className="mvp-cta mvp-cta--secondary mvp-cta--sm">
            View all hotels <ArrowRight size={16} aria-hidden />
          </Link>
        </div>

        {hotels === null && !error && (
          <div className="mvp-shelf" aria-busy="true" aria-label="Loading hotels">
            {[0, 1, 2].map((i) => <div key={i} className="mv-skel mvp-skel-card" />)}
          </div>
        )}

        {error && (
          <div className="mvp-state" role="alert">
            <div className="mvp-state-ico"><RefreshCw size={24} aria-hidden /></div>
            <h2>We couldn’t load the hotels</h2>
            <p>Check your connection and try again.</p>
            <button type="button" className="mvp-cta mvp-cta--primary" onClick={() => load(true)}>Try again</button>
          </div>
        )}

        {hotels && hotels.length === 0 && (
          <div className="mvp-state">
            <div className="mvp-state-ico"><Store size={24} aria-hidden /></div>
            <h2>No hotels yet</h2>
            <p>Hotels appear here once they have joined and been approved. Run one? You can apply today.</p>
            <Link to="/register/hotel" className="mvp-cta mvp-cta--primary">Register a hotel</Link>
          </div>
        )}

        {hotels && hotels.length > 0 && (
          <div
            ref={shelfRef}
            className="mvp-shelf"
            aria-label="Participating hotels. Move your pointer across the shelf to browse."
          >
            {featured.map((h) => <HotelCard key={h.id} hotel={h} preview={previews[h.id]} distanceKm={Number.isFinite(h.distance_km) ? h.distance_km : undefined} />)}
          </div>
        )}
      </div>
    </section>
  );
}

/** Section C — two asymmetric panels: students (peach, raised) and hotels (coffee, inset). */
function WhyMealvest() {
  return (
    <section className="mvp-section" aria-labelledby="mvp-why-title">
      <div className="mv-container">
        <span className="mvp-eyebrow">Why MEALVEST</span>
        <h2 id="mvp-why-title" className="mvp-h2" style={{ marginBottom: 26, maxWidth: 640 }}>
          Clearer spending for students. A steady network for hotels.
        </h2>

        <div className="mvp-why">
          <div className="mvp-panel mvp-panel--student">
            <GraduationCap size={30} aria-hidden color="#E5482E" />
            <h3>For students</h3>
            <p>Know what you can spend on food each day, and eat at hotels that take part.</p>
            <ul className="mvp-benefits">
              <Benefit icon={TrendingUp}>A plan is spread into a daily amount, so your money is paced across the whole plan.</Benefit>
              <Benefit icon={PiggyBank}>On plans that allow it, an unspent daily amount can carry over.</Benefit>
              <Benefit icon={Wallet}>Need more? Add a Meal Boost to your current plan.</Benefit>
              <Benefit icon={QrCode}>Redeem meals with a QR meal pass and review your orders in the app.</Benefit>
            </ul>
            <div className="mvp-panel-actions">
              <Link to="/register/student" className="mvp-cta mvp-cta--primary">Create student account</Link>
              <Link to="/login" className="mvp-cta mvp-cta--ghost">Login</Link>
            </div>
          </div>

          <div className="mvp-panel mvp-panel--hotel">
            <Building2 size={30} aria-hidden color="#F5A623" />
            <h3>For hotels</h3>
            <p>Join the MEALVEST network and manage student meals from one place.</p>
            <ul className="mvp-benefits">
              <Benefit icon={ScanLine}>Scan and redeem student QR meal passes.</Benefit>
              <Benefit icon={ClipboardList}>Manage your menu and see your orders.</Benefit>
              <Benefit icon={Users}>Give your staff their own accounts.</Benefit>
              <Benefit icon={ShieldCheck}>Applications are reviewed before a hotel is listed, and payouts are verified first.</Benefit>
            </ul>
            <Link to="/register/hotel" className="mvp-cta mvp-cta--secondary">Register a hotel</Link>
          </div>
        </div>
      </div>
    </section>
  );
}


function Benefit({ icon: Icon, children }: { icon: React.ComponentType<{ size?: number; "aria-hidden"?: boolean }>; children: React.ReactNode }) {
  return (
    <li>
      <span className="mvp-ico"><Icon size={17} aria-hidden /></span>
      <span>{children}</span>
    </li>
  );
}