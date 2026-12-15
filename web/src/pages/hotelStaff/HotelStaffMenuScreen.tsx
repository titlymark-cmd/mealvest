import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ImageOff, SearchX, UtensilsCrossed } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import {
  Banner,
  Chips,
  EmptyState,
  HdSwitch,
  PageHeader,
  Panel,
  SearchBox,
  StatusPill,
  useNotice,
  whole,
} from "../../components/hotel/hd";
import { fetchOwnMenu, updateMenuItem, HotelMenuItem } from "../../services/hotelStaffApi";
import { SkeletonCards, SkeletonRegion } from "../../components/ui/Skeleton";

const CATEGORIES = ["breakfast", "lunch", "dinner", "snacks", "drinks", "other"];

export default function HotelStaffMenuScreen() {
  const { authFetch } = useAuth();
  const { notice, notify } = useNotice();
  const [items, setItems] = useState<HotelMenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await fetchOwnMenu(authFetch));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the menu.");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleAvailable = async (item: HotelMenuItem) => {
    if (busyId) return;
    setBusyId(item.id);
    try {
      const updated = await updateMenuItem(authFetch, item.id, { available: !item.available });
      setItems((current) => current.map((entry) => (entry.id === updated.id ? updated : entry)));
      notify(updated.available ? `“${updated.name}” marked available.` : `“${updated.name}” marked unavailable.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update this meal.", "bad");
    } finally {
      setBusyId(null);
    }
  };

  const chips = useMemo(
    () => [
      { value: "all", label: "All", count: items.length },
      ...CATEGORIES.filter((c) => items.some((i) => i.category === c)).map((c) => ({
        value: c,
        label: c,
        count: items.filter((i) => i.category === c).length,
      })),
    ],
    [items]
  );

  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return items.filter(
      (item) =>
        (category === "all" || item.category === category) &&
        (!normalized || item.name.toLowerCase().includes(normalized) || (item.description ?? "").toLowerCase().includes(normalized))
    );
  }, [items, category, query]);

  const availableCount = items.filter((item) => item.available).length;

  return (
    <div className="hd-page mv-page">
      <PageHeader
        eyebrow="Staff menu"
        title="Menu availability"
        subtitle={loading ? undefined : `${availableCount} of ${items.length} meals available`}
      />

      {error && (
        <Banner tone="bad" title="Couldn't load the menu" action={
          <button className="hd-btn hd-btn-dark hd-btn-sm" onClick={() => { setLoading(true); load(); }}>Try again</button>
        }>
          {error}
        </Banner>
      )}

      {items.length > 0 && (
        <div className="hd-toolbar">
          <Chips label="Filter by category" options={chips} value={category} onChange={setCategory} />
          <SearchBox label="Search menu" placeholder="Search meals" value={query} onChange={setQuery} />
        </div>
      )}

      {loading ? (
        <SkeletonRegion label="menu">
          <SkeletonCards count={6} />
        </SkeletonRegion>
      ) : items.length === 0 && !error ? (
        <EmptyState icon={<UtensilsCrossed size={22} />} title="The menu is empty">
          The hotel owner can add meals. You can update availability as soon as items are listed.
        </EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState icon={<SearchX size={22} />} title="No meals found">
          Try a different search or category.
        </EmptyState>
      ) : (
        <ul className="hd-menu-grid" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {visible.map((item) => (
            <li key={item.id}>
              <Panel as="article" className="hd-dish" data-hidden={!item.available} style={{ height: "100%" }}>
                <div className="hd-dish-img">
                  {item.image_url ? <img src={item.image_url} alt={item.name} loading="lazy" /> : <ImageOff size={28} aria-label="No photo" />}
                </div>
                <div className="hd-dish-body">
                  <div className="hd-dish-line">
                    <StatusPill tone="muted">{item.category}</StatusPill>
                    <span className="hd-amount">{whole(item.price)}</span>
                  </div>
                  <h2 className="hd-dish-name">{item.name}</h2>
                  {item.description && <p className="hd-dish-desc">{item.description}</p>}
                  <div className="hd-dish-foot">
                    <HdSwitch
                      checked={item.available}
                      disabled={busyId === item.id}
                      onChange={() => toggleAvailable(item)}
                      label={busyId === item.id ? "Saving…" : item.available ? "Available" : "Unavailable"}
                    />
                  </div>
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
      {notice}
    </div>
  );
}
