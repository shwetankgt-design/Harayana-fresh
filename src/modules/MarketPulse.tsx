import { useMemo, useState } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend, BarChart, Bar } from "recharts";
import { Bell, Store } from "lucide-react";
import { Badge, Card, EmptyState, IllustrativeTag, SectionHeader, StatCard, Table, Td, Th } from "../components/ui";
import { buyerRequirements, marketSignals } from "../data/seed";
import type { Crop, District, MarketSignal } from "../data/types";
import { DISTRICTS } from "../data/seed";
import { MARKET_CROPS, advisoryFeed, cropBalance, mandiPrices, priceSeries, priceSummary, type Severity } from "../lib/marketData";
import { useLang } from "../lib/i18n";
import { ChartCard, ChartTooltip } from "../components/charts";

const COLORS: Record<Crop, string> = { Kinnow: "#EC6B24", Guava: "#16A34A", Mango: "#F5A623", Tomato: "#DC2626", Potato: "#7B5AA6", Onion: "#2563EB" };
const SEV_TONE: Record<Severity, "bad" | "warn" | "neutral"> = { High: "bad", Medium: "warn", Low: "neutral" };

const pctText = (n: number) => `${n > 0 ? "+" : ""}${n}%`;
const rs = (n: number) => `Rs ${Math.round(n).toLocaleString("en-IN")}`;

export function PriceTrendPanel({ crops, district, title = "Price trend, last 30 days" }: { crops: Crop[]; district?: District; title?: string }) {
  const { t } = useLang();
  const data = useMemo(() => {
    const series = crops.map((c) => priceSeries(c, 30, district));
    return series[0].map((p, i) => ({ label: p.label, ...Object.fromEntries(crops.map((c, j) => [c, series[j][i].price])) }));
  }, [crops, district]);
  return (
    <ChartCard title={title} subtitle="Rs per Qtl, daily average price" right={<IllustrativeTag label="Simulated prices" />} rows={data as unknown as Record<string, unknown>[]} filename="price-trend-30-days">
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={4} />
          <YAxis tick={{ fontSize: 10 }} domain={["auto", "auto"]} />
          <Tooltip content={<ChartTooltip />} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {crops.map((c) => <Line isAnimationActive={false} key={c} type="monotone" dataKey={c} name={t(c)} stroke={COLORS[c]} strokeWidth={2} dot={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function PriceSummaryTable({ crops, district }: { crops: Crop[]; district?: District }) {
  const { t } = useLang();
  const rows = crops.map((c) => priceSummary(c, district));
  return (
    <Card>
      <SectionHeader title="Price summary and sell or hold guide" subtitle="Indicative guide from the last 30 days. Not financial advice." right={<IllustrativeTag label="Experimental / Indicative" />} />
      <Table>
        <thead><tr><Th>Crop</Th><Th>Today (Rs/Qtl)</Th><Th>7-day</Th><Th>30-day</Th><Th>30-day range</Th><Th>Volatility</Th><Th>Guide</Th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.crop}>
              <Td className="font-medium">{t(r.crop)}</Td>
              <Td className="font-semibold">{r.latest.toLocaleString("en-IN")}</Td>
              <Td className={r.weekChangePct >= 0 ? "text-good font-semibold" : "text-bad font-semibold"}>{pctText(r.weekChangePct)}</Td>
              <Td className={r.monthChangePct >= 0 ? "text-good font-semibold" : "text-bad font-semibold"}>{pctText(r.monthChangePct)}</Td>
              <Td className="text-xs">{r.low30.toLocaleString("en-IN")} to {r.high30.toLocaleString("en-IN")}</Td>
              <Td>{r.volatilityPct}%</Td>
              <Td><Badge tone={r.advice === "Sell now" ? "good" : r.advice === "Hold" ? "warn" : "neutral"}>{r.advice}</Badge></Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}

export function MandiBoard({ crops, district, nearTo }: { crops?: Crop[]; district?: District; nearTo?: District }) {
  const { t } = useLang();
  const [crop, setCrop] = useState<Crop | "">("");
  const [d, setD] = useState<string>(district ?? "");
  const rows = useMemo(
    () =>
      mandiPrices()
        .filter((r) => (!crops || crops.includes(r.crop)) && (!crop || r.crop === crop) && (!d || r.district === d))
        .sort((a, b) => (nearTo ? Number(b.district === nearTo) - Number(a.district === nearTo) : 0) || b.modal - a.modal),
    [crops, crop, d, nearTo]
  );
  const districts = [...new Set(mandiPrices().map((r) => r.district))].sort();
  const best = rows.length ? rows.reduce((m, r) => (r.modal > m.modal ? r : m), rows[0]) : null;
  const totalArrivals = rows.reduce((s, r) => s + r.arrivals_qtl, 0);
  return (
    <Card>
      <SectionHeader title="Mandi price board" subtitle="Modal, minimum and maximum price and arrivals by mandi" right={<IllustrativeTag label="Simulated e-Kharid feed" />} />
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select className="input !w-auto" value={crop} onChange={(e) => setCrop(e.target.value as Crop | "")}><option value="">{t("All crops")}</option>{(crops ?? MARKET_CROPS).map((c) => <option key={c}>{c}</option>)}</select>
        <select className="input !w-auto" value={d} onChange={(e) => setD(e.target.value)}><option value="">{t("All districts")}</option>{districts.map((x) => <option key={x}>{x}</option>)}</select>
        {best && <span className="text-xs text-muted">Best modal price: <b className="text-ink">{best.crop} {rs(best.modal)}</b> at {best.mandi}. Total arrivals shown: {totalArrivals.toLocaleString("en-IN")} Qtl.</span>}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={<Store size={20} />} title="No mandi prices" body="Change the crop or district filter." />
      ) : (
        <div className="max-h-96 overflow-y-auto">
          <Table>
            <thead><tr><Th>Mandi</Th><Th>District</Th><Th>Crop</Th><Th>Modal</Th><Th>Min</Th><Th>Max</Th><Th>Arrivals (Qtl)</Th><Th>Change</Th></tr></thead>
            <tbody>
              {rows.slice(0, 80).map((r) => (
                <tr key={`${r.mandi}-${r.crop}`}>
                  <Td className="font-medium text-xs">{r.mandi}</Td>
                  <Td className="text-xs">{r.district}</Td>
                  <Td>{t(r.crop)}</Td>
                  <Td className="font-semibold">{r.modal.toLocaleString("en-IN")}</Td>
                  <Td className="text-xs">{r.min.toLocaleString("en-IN")}</Td>
                  <Td className="text-xs">{r.max.toLocaleString("en-IN")}</Td>
                  <Td>{r.arrivals_qtl}</Td>
                  <Td className={r.changePct >= 0 ? "text-good font-semibold text-xs" : "text-bad font-semibold text-xs"}>{pctText(r.changePct)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      <p className="subtle text-xs mt-2">Prices in Rs per Qtl. Showing the top 80 rows of {rows.length}.</p>
    </Card>
  );
}

export function AdvisoryFeedPanel({ crops, district, title = "Advisory feed" }: { crops?: Crop[]; district?: District; title?: string }) {
  const { t } = useLang();
  const [sev, setSev] = useState<"" | Severity>("");
  const items = advisoryFeed({ crops, district }).filter((a) => !sev || a.severity === sev);
  return (
    <Card>
      <SectionHeader
        title={title}
        subtitle="Official notices first, then indicative crop-calendar advice for this month"
        right={
          <select className="input !w-auto text-xs" value={sev} onChange={(e) => setSev(e.target.value as Severity | "")}>
            <option value="">{t("All severities")}</option><option>High</option><option>Medium</option><option>Low</option>
          </select>
        }
      />
      {items.length === 0 ? (
        <EmptyState icon={<Bell size={20} />} title="No advisories" body="Nothing is active for this crop and district right now." />
      ) : (
        <div className="space-y-2.5">
          {items.map((a) => (
            <div key={a.id} className="rounded-xl border border-border p-3">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="text-sm font-semibold text-ink">{a.title}</div>
                <div className="flex gap-1.5 flex-wrap">
                  <Badge tone={SEV_TONE[a.severity]}>{a.severity}</Badge>
                  <Badge>{a.category}</Badge>
                  {a.crop !== "All" && <Badge tone="orange">{t(a.crop)}</Badge>}
                  {a.official ? <Badge tone="good">Official</Badge> : <Badge>Indicative</Badge>}
                </div>
              </div>
              <p className="text-xs text-muted mt-1.5 leading-relaxed">{a.body}</p>
              <p className="text-[11px] text-muted mt-1.5">{a.source}{a.issued ? ` · ${a.issued}` : ""}{a.districts ? ` · ${a.districts.join(", ")}` : " · Statewide"}</p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// Crop x district grid of signal direction: where prices are rising or falling.
export function SignalHeatmap({ signals }: { signals?: MarketSignal[] }) {
  const { t } = useLang();
  const list = signals ?? marketSignals;
  const cell = (crop: Crop, d: District) => list.find((s) => s.crop === crop && s.district === d);
  return (
    <Card>
      <SectionHeader title="Signal heatmap" subtitle="Price direction by crop and district, from realised orders. Blank means no signal yet." />
      <div className="overflow-x-auto">
        <table className="text-xs border-collapse w-full min-w-[520px]">
          <thead>
            <tr><th className="text-left p-2 text-muted font-semibold">{t("Crop")}</th>{DISTRICTS.map((d) => <th key={d} className="p-2 text-muted font-semibold">{d}</th>)}</tr>
          </thead>
          <tbody>
            {MARKET_CROPS.map((c) => (
              <tr key={c}>
                <td className="p-2 font-semibold text-ink">{t(c)}</td>
                {DISTRICTS.map((d) => {
                  const s = cell(c, d);
                  const bg = !s ? "bg-surface" : s.direction === "Rising" ? "bg-good/20 text-good" : s.direction === "Falling" ? "bg-bad/20 text-bad" : "bg-gt-purple/10 text-gt-purple";
                  return <td key={d} className={`p-2 text-center font-semibold rounded ${bg}`}>{s ? pctText(s.price_change_pct) : ""}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function SupplyDemandChart({ district }: { district?: District }) {
  const { t } = useLang();
  const data = cropBalance(district).map((b) => ({ crop: t(b.crop), supply: b.supply, demand: b.demand }));
  return (
    <ChartCard title="Expected supply vs identified buyer demand" subtitle="Qtl by crop. Supply is member crop plans; demand is buyer requirements." rows={data as unknown as Record<string, unknown>[]} filename="expected-supply-vs-identified-buyer-demand"><ResponsiveContainer width="100%" height={240}>
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
          <XAxis dataKey="crop" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 10 }} />
          <Tooltip content={<ChartTooltip />} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar isAnimationActive={false} dataKey="supply" name={t("Expected supply")} fill="#4E2A84" radius={[4, 4, 0, 0]} />
          <Bar isAnimationActive={false} dataKey="demand" name={t("Buyer demand")} fill="#EC6B24" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer></ChartCard>
  );
}

// KPI strip for the analytical view.
export function MarketKpis({ district }: { district?: District }) {
  const sig = marketSignals.filter((s) => !district || s.district === district);
  const summaries = MARKET_CROPS.map((c) => priceSummary(c, district));
  const rising = sig.filter((s) => s.direction === "Rising").length;
  const falling = sig.filter((s) => s.direction === "Falling").length;
  const volatile = summaries.reduce((m, s) => (s.volatilityPct > m.volatilityPct ? s : m), summaries[0]);
  const mover = summaries.reduce((m, s) => (Math.abs(s.weekChangePct) > Math.abs(m.weekChangePct) ? s : m), summaries[0]);
  const feed = advisoryFeed({ district });
  const demand = buyerRequirements.filter((r) => !district || r.district_preference.includes(district)).reduce((s, r) => s + r.quantity_qtl, 0);
  const balance = cropBalance(district);
  const supply = balance.reduce((s, b) => s + b.supply, 0);
  const arrivals = mandiPrices().filter((m) => !district || m.district === district).reduce((s, m) => s + m.arrivals_qtl, 0);
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3 mb-4">
      <StatCard label="Active Signals" value={String(sig.length)} />
      <StatCard label="Rising" value={String(rising)} tone="good" sub={`${falling} falling`} />
      <StatCard label="Biggest 7-day mover" value={mover.crop} sub={pctText(mover.weekChangePct)} tone={mover.weekChangePct >= 0 ? "good" : "bad"} />
      <StatCard label="Most volatile crop" value={volatile.crop} sub={`${volatile.volatilityPct}% swing`} tone="warn" />
      <StatCard label="Buyer demand" value={`${demand.toLocaleString("en-IN")} Qtl`} sub="Open requirements" />
      <StatCard label="Expected supply" value={`${Math.round(supply).toLocaleString("en-IN")} Qtl`} sub={supply > demand ? `${Math.round(((supply - demand) / Math.max(supply, 1)) * 100)}% unmatched` : undefined} />
      <StatCard label="Mandi arrivals" value={`${arrivals.toLocaleString("en-IN")} Qtl`} sub="Simulated, today" />
      <StatCard label="Active advisories" value={String(feed.length)} tone={feed.some((f) => f.severity === "High") ? "bad" : "neutral"} sub={`${feed.filter((f) => f.severity === "High").length} high severity`} />
    </div>
  );
}

// Compact KPI strip for farmers and PG managers, for their own crops and district.
export function FarmerMarketKpis({ crops, district }: { crops: Crop[]; district: District }) {
  const sums = crops.map((c) => priceSummary(c, district));
  const mandis = mandiPrices().filter((m) => m.district === district && crops.includes(m.crop));
  const bestMandi = mandis.length ? mandis.reduce((m, r) => (r.modal > m.modal ? r : m), mandis[0]) : null;
  const up = sums.filter((s) => s.weekChangePct > 0).length;
  const demand = buyerRequirements.filter((r) => crops.includes(r.crop) && r.district_preference.includes(district)).reduce((s, r) => s + r.quantity_qtl, 0);
  const alerts = advisoryFeed({ crops, district });
  return (
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
      <StatCard label="Your crops" value={String(crops.length)} sub={crops.join(", ")} />
      <StatCard label="Prices up this week" value={`${up} of ${sums.length}`} tone={up >= sums.length / 2 ? "good" : "warn"} />
      <StatCard label="Best mandi price" value={bestMandi ? rs(bestMandi.modal) : "-"} sub={bestMandi ? `${bestMandi.crop}, ${bestMandi.mandi}` : undefined} />
      <StatCard label="Buyer demand" value={`${demand.toLocaleString("en-IN")} Qtl`} sub={`In ${district}`} />
      <StatCard label="Advisories for you" value={String(alerts.length)} tone={alerts.some((a) => a.severity === "High") ? "bad" : "neutral"} sub={`${alerts.filter((a) => a.severity === "High").length} high severity`} />
    </div>
  );
}

