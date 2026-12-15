import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Users, Building2, ShoppingCart, Wallet } from "lucide-react";
import { Spinner } from "../../components/Spinner";
import { COLORS } from "../../styles/theme";
import { useAuth } from "../../context/AuthContext";
import { formatKsh } from "../../components/admin/adminFormat";
import { fetchAdminOverview, fetchRevenueAnalytics, AdminOverview, RevenueAnalytics, RevenueDailyPoint, AnalyticsRange } from "../../services/adminApi";
import "../../styles/admin.css";

const RANGE_OPTIONS = [7, 30, 90] as const;

const todayIso = () => new Date().toISOString().slice(0, 10);
const daysAgoIso = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
function longDate(iso: string): string {
  return new Date(iso + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function formatKshCompact(value: number): string {
  if (value >= 1_000_000) return `KSh ${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `KSh ${(value / 1_000).toFixed(1)}K`;
  return `KSh ${Math.round(value)}`;
}

function niceMax(value: number): number {
  if (value <= 0) return 100;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

function shortDate(iso: string): string {
  // Accepts "YYYY-MM-DD" or a full timestamp (what the daily series sends).
  const d = new Date(iso.includes("T") ? iso : iso + "T00:00:00");
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Smooth path that never overshoots the data (flat tangents at each point). */
function smoothPath(pts: [number, number][]): string {
  return pts
    .map(([x, y], i) => {
      if (i === 0) return `M ${x.toFixed(1)} ${y.toFixed(1)}`;
      const [px, py] = pts[i - 1];
      const mid = ((px + x) / 2).toFixed(1);
      return `C ${mid} ${py.toFixed(1)}, ${mid} ${y.toFixed(1)}, ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2 || !values.some((v) => v > 0)) return null;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i): [number, number] => [(i / (values.length - 1)) * 100, 36 - (v / max) * 32]);
  return (
    <svg className="an2-spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
      <path d={smoothPath(pts)} />
    </svg>
  );
}

function StatCard({ icon, label, value, sub, trend }: { icon: React.ReactNode; label: string; value: string; sub: string; trend?: number[] }) {
  return (
    <article className="an2-stat">
      <span className="an2-orb">{icon}</span>
      <div className="an2-stat-body">
        <span className="an2-stat-label">{label}</span>
        <strong>{value}</strong>
        <small>{sub}</small>
      </div>
      {trend && <Sparkline values={trend} />}
    </article>
  );
}

/**
 * Gross meal revenue (filled area) and MEALVEST payout fee (dashed line, so
 * the two differ by more than colour) on one shared KSh axis, with a hover
 * crosshair and tooltip.
 */
function RevenueChart({ daily }: { daily: RevenueDailyPoint[] }) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const W = 720;
  const H = 270;
  const PAD_LEFT = 62;
  const PAD_RIGHT = 20;
  const PAD_TOP = 14;
  const PAD_BOTTOM = 34;
  const innerW = W - PAD_LEFT - PAD_RIGHT;
  const innerH = H - PAD_TOP - PAD_BOTTOM;

  const points = daily.map((d) => ({ date: d.date, gross: Number(d.gross), commission: Number(d.commission) }));

  const peak = Math.max(0, ...points.map((p) => Math.max(p.gross, p.commission)));
  // An all-zero window still needs a readable axis (0 … 100, not 0, 1, 1, 2, 2).
  const maxValue = niceMax(peak * 1.15);
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxValue);

  const xAt = (i: number) => (points.length <= 1 ? PAD_LEFT : PAD_LEFT + (i / (points.length - 1)) * innerW);
  const yAt = (v: number) => PAD_TOP + innerH - (v / maxValue) * innerH;
  const pathFor = (key: "gross" | "commission") => smoothPath(points.map((p, i): [number, number] => [xAt(i), yAt(p[key])]));

  // At most ~7 evenly spaced date labels, counted back from the latest day
  // so the final label never collides with its neighbour.
  const labelStep = Math.max(1, Math.ceil(points.length / 7));

  function handlePointer(clientX: number) {
    const svg = svgRef.current;
    if (!svg || points.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * W;
    const i = Math.round(((relX - PAD_LEFT) / innerW) * (points.length - 1));
    setHoverIndex(Math.min(points.length - 1, Math.max(0, i)));
  }

  // hoverIndex can outlive a range change, so guard the lookup.
  const hovered = hoverIndex !== null ? points[hoverIndex] ?? null : null;
  const tooltipOnLeft = hoverIndex !== null && hoverIndex > points.length / 2;

  return (
    <div className="an2-chart">
      <div className="an2-legend">
        <span><i className="gross" />Gross meal revenue</span>
        <span><i className="fee" />MEALVEST payout fee</span>
        <span>Amounts in KSh</span>
      </div>
      <div className="an2-plot">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="Daily gross meal revenue and payout fee"
          onMouseMove={(e) => handlePointer(e.clientX)}
          onMouseLeave={() => setHoverIndex(null)}
          onTouchStart={(e) => handlePointer(e.touches[0].clientX)}
          onTouchMove={(e) => handlePointer(e.touches[0].clientX)}
          onTouchEnd={() => setHoverIndex(null)}
        >
          <defs>
            <linearGradient id="an2-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#FF8A3D" stopOpacity=".7" />
              <stop offset="1" stopColor="#E5482E" stopOpacity=".05" />
            </linearGradient>
          </defs>

          {gridLines.map((v, i) => (
            <g key={i}>
              <line className="an2-grid" x1={PAD_LEFT} x2={W - PAD_RIGHT} y1={yAt(v)} y2={yAt(v)} />
              <text x={PAD_LEFT - 10} y={yAt(v) + 4} textAnchor="end">{formatKshCompact(v).replace("KSh ", "")}</text>
            </g>
          ))}

          {points.map((p, i) =>
            (points.length - 1 - i) % labelStep === 0 ? (
              <text key={p.date} x={xAt(i)} y={H - 10} textAnchor={i === points.length - 1 ? "end" : "middle"}>{shortDate(p.date)}</text>
            ) : null
          )}

          {points.length > 0 && (
            <>
              <path d={`${pathFor("gross")} L ${xAt(points.length - 1)} ${yAt(0)} L ${xAt(0)} ${yAt(0)} Z`} fill="url(#an2-fill)" />
              <path className="an2-line gross" d={pathFor("gross")} />
              <path className="an2-line fee" d={pathFor("commission")} />
              <circle className="an2-dot" cx={xAt(points.length - 1)} cy={yAt(points[points.length - 1].gross)} r={5} />
            </>
          )}

          {hovered && (
            <>
              <line className="an2-cross" x1={xAt(hoverIndex!)} x2={xAt(hoverIndex!)} y1={PAD_TOP} y2={PAD_TOP + innerH} />
              <circle className="an2-dot" cx={xAt(hoverIndex!)} cy={yAt(hovered.gross)} r={5} />
              <circle className="an2-dot fee" cx={xAt(hoverIndex!)} cy={yAt(hovered.commission)} r={4} />
            </>
          )}
        </svg>

        {hovered && (
          <div
            className="an2-tooltip"
            style={{ left: `${(xAt(hoverIndex!) / W) * 100}%`, transform: tooltipOnLeft ? "translateX(calc(-100% - 10px))" : "translateX(10px)" }}
          >
            <b>{shortDate(hovered.date)}</b>
            <span>Gross: {formatKsh(hovered.gross)}</span>
            <span>Payout fee: {formatKsh(hovered.commission)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AdminAnalyticsScreen() {
  const { authFetch } = useAuth();
  const navigate = useNavigate();
  // Student and hotel counts for the top cards (existing overview endpoint).
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  // Either a preset (7/30/90 days ending today) or an explicit custom
  // range — the server validates and echoes back the exact dates used.
  const [range, setRange] = useState<AnalyticsRange>({ days: 30 });
  const [customFrom, setCustomFrom] = useState(daysAgoIso(29));
  const [customTo, setCustomTo] = useState(todayIso());
  const [customOpen, setCustomOpen] = useState(false);
  const [data, setData] = useState<RevenueAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (r: AnalyticsRange) => {
      setLoading(true);
      setError(null);
      try {
        const result = await fetchRevenueAnalytics(authFetch, r);
        setData(result);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load revenue analytics.");
      } finally {
        setLoading(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    load(range);
  }, [load, range]);

  useEffect(() => {
    // If this fails the two cards show a dash; the rest of the page still works.
    fetchAdminOverview(authFetch).then(setOverview).catch(() => setOverview(null));
  }, [authFetch]);

  const applyCustom = () => {
    if (!customFrom || !customTo) return setError("Pick both a start and an end date.");
    if (customTo < customFrom) return setError("The end date must not be before the start date.");
    setRange({ from: customFrom, to: customTo });
  };

  const activePreset = "days" in range ? range.days : null;
  const windowLabel = data ? `${longDate(data.from)} – ${longDate(data.to)} (${data.days} day${data.days === 1 ? "" : "s"})` : "";

  const byHotelRows = useMemo(
    () => (data?.byHotel ?? []).map((h) => ({ id: h.id, name: h.name, commission: Number(h.commission) })),
    [data]
  );

  const effectiveRate = useMemo(() => {
    if (!data) return null;
    const gross = Number(data.lifetime.gross_transaction_value);
    const commission = Number(data.lifetime.total_commission);
    if (gross <= 0) return null;
    return ((commission / gross) * 100).toFixed(1);
  }, [data]);

  if (loading && !data) {
    return (
      <div className="an2 an2-center">
        <Spinner size="large" color={COLORS.primary} />
      </div>
    );
  }

  const showCustom = customOpen || activePreset === null;
  const periodGross = data?.window.gross ?? 0;
  const periodFee = data?.window.commission ?? 0;
  const feeShare = periodGross > 0 ? (periodFee / periodGross) * 100 : 0;
  const hotelShare = periodGross > 0 ? 100 - feeShare : 0;

  return (
    <div className="an2" aria-busy={loading}>
      <header className="an2-head">
        <div>
          <span className="an2-kicker">Analytics</span>
          <h1>Platform Analytics</h1>
          <p>Track performance and key metrics across Mealvest.</p>
        </div>
        <div className="an2-range">
          <select
            className="an2-select"
            aria-label="Date range"
            value={showCustom ? "custom" : String(activePreset)}
            onChange={(e) => {
              if (e.target.value === "custom") return setCustomOpen(true);
              setCustomOpen(false);
              setRange({ days: Number(e.target.value) as (typeof RANGE_OPTIONS)[number] });
            }}
          >
            {RANGE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>Last {opt} days</option>
            ))}
            <option value="custom">Custom dates</option>
          </select>
          {data && <small>{windowLabel}</small>}
        </div>
      </header>

      {showCustom && (
        <div className="an2-custom">
          <label>
            From
            <input type="date" value={customFrom} max={customTo || todayIso()} onChange={(e) => setCustomFrom(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" value={customTo} min={customFrom} max={todayIso()} onChange={(e) => setCustomTo(e.target.value)} />
          </label>
          <button type="button" className="an2-apply" onClick={applyCustom}>Apply</button>
        </div>
      )}

      {error && <p className="an2-error" role="alert">{error}</p>}

      {data && (
        <>
          <div className="an2-stats">
            <StatCard
              icon={<Users />}
              label="Total Students"
              value={overview ? Number(overview.students).toLocaleString() : "—"}
              sub="Registered"
            />
            <StatCard
              icon={<Building2 />}
              label="Total Hotels"
              value={overview ? Number(overview.hotels.total).toLocaleString() : "—"}
              sub={overview ? `${overview.hotels.active} active` : "Partners"}
            />
            <StatCard
              icon={<ShoppingCart />}
              label="Meals Redeemed"
              value={Number(data.lifetime.total_redeemed).toLocaleString()}
              sub={`${data.window.orders_count.toLocaleString()} this period`}
              trend={data.daily.map((d) => Number(d.orders_count))}
            />
            <StatCard
              icon={<Wallet />}
              label="Total Revenue"
              value={formatKsh(data.lifetime.gross_transaction_value)}
              sub={`${formatKsh(periodGross)} this period`}
              trend={data.daily.map((d) => Number(d.gross))}
            />
          </div>

          <div className="an2-row">
            <section className="an2-panel">
              <div className="an2-panel-head">
                <h2>Revenue Overview</h2>
              </div>
              <div className="an2-headline">
                <strong>{formatKsh(periodGross)}</strong>
                <span>gross meal revenue in this period</span>
              </div>
              <RevenueChart daily={data.daily} />
            </section>

            <section className="an2-panel">
              <h2>Key Insights</h2>
              <div className="an2-insight">
                <span>Payout fees this period</span>
                <strong>{formatKsh(periodFee)}</strong>
                <small>{formatKsh(data.lifetime.total_commission)} all-time</small>
              </div>
              <div className="an2-insight">
                <span>Effective payout fee rate</span>
                <strong>{effectiveRate !== null ? `${effectiveRate}%` : "—"}</strong>
                <small>Payout fee ÷ gross, all-time</small>
              </div>
              <div className="an2-insight">
                <span>Plans collected this period</span>
                <strong>{formatKsh(data.window.plans_amount)}</strong>
                <small>
                  {formatKsh(data.lifetime.total_plans_collected)} all-time from {data.lifetime.total_plans_count} payments
                </small>
              </div>
            </section>
          </div>

          <div className="an2-row an2-row-low">
            <section className="an2-panel">
              <h2>Performance Breakdown</h2>
              <div className="an2-breakdown">
                <div
                  className="an2-donut"
                  style={{ "--fee": feeShare, "--all": periodGross > 0 ? 100 : 0 } as React.CSSProperties}
                  aria-hidden="true"
                >
                  <span>{formatKshCompact(periodGross)}</span>
                </div>
                <ul>
                  <li><i className="hotels" />Hotels’ share<b>{hotelShare.toFixed(0)}%</b></li>
                  <li><i className="fee" />Payout fees<b>{feeShare.toFixed(0)}%</b></li>
                </ul>
              </div>
            </section>

            <section className="an2-panel">
              <div className="an2-panel-head">
                <h2>Top Hotels</h2>
                <button type="button" className="an2-viewall" onClick={() => navigate("/admin/hotels")}>View all</button>
              </div>
              {byHotelRows.length === 0 ? (
                <p className="an2-empty">No payout fees have been earned in this period yet. Try a longer date range.</p>
              ) : (
                <ol className="an2-hotels">
                  {byHotelRows.map((h, i) => (
                    <li key={h.id}>
                      <span className="an2-rank">{i + 1}</span>
                      <span className="an2-hotel-name">{h.name}</span>
                      <b>{formatKsh(h.commission)}</b>
                    </li>
                  ))}
                </ol>
              )}
              {byHotelRows.length > 0 && <small className="an2-note">Ranked by payout fees generated</small>}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
