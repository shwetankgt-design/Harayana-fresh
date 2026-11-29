import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend } from "recharts";
import { Boxes, ChevronDown, ChevronUp, Sprout, Warehouse, Scissors, PackageCheck, Truck, CheckCircle2, Search, ScanSearch } from "lucide-react";
import { Badge, Card, EmptyState, PageHeader, SectionHeader, StatCard, Table, Td, Th } from "../components/ui";
import { useRole } from "../lib/role";
import {
  BASE_PRICE_PER_QTL, TODAY, buyerById, cropPlans, DISTRICTS, farmerById, inventoryLots, listingById, lotsByFarmer, lotsByPackhouse, lotsByPg,
  orders, ordersByBuyer, packhouseById, pgById,
} from "../data/seed";
import type { Crop, Grade, InventoryLot, LotStage } from "../data/types";
import { qualityStatus } from "../lib/intelligence";
import { formatDateTime, formatINR } from "../lib/format";
import { useLang } from "../lib/i18n";
import { ChartCard, ChartTooltip, CsvButton } from "../components/charts";

const STAGE_ORDER: LotStage[] = ["Harvested", "Received at Packhouse", "Graded", "Packed", "Dispatched", "Delivered to Buyer"];
const STAGE_ICON: Record<LotStage, typeof Sprout> = {
  Harvested: Sprout,
  "Received at Packhouse": Warehouse,
  Graded: Scissors,
  Packed: PackageCheck,
  Dispatched: Truck,
  "Delivered to Buyer": CheckCircle2,
};
const STAGE_TONE: Record<LotStage, "good" | "warn" | "bad" | "neutral" | "orange"> = {
  Harvested: "neutral",
  "Received at Packhouse": "orange",
  Graded: "orange",
  Packed: "warn",
  Dispatched: "warn",
  "Delivered to Buyer": "good",
};
const STAGE_COLOR = ["#A78BFA", "#F59E0B", "#38BDF8", "#7C3AED", "#FB923C", "#16A34A"];
const CROPS: Crop[] = ["Kinnow", "Guava", "Mango", "Tomato", "Potato", "Onion"];
const GRADES: Grade[] = ["Grade A (Premium)", "Grade B (Standard)", "Grade C (Processing)"];
const GRADE_FACTOR: Record<Grade, number> = { "Grade A (Premium)": 1.15, "Grade B (Standard)": 1, "Grade C (Processing)": 0.8 };

// Typical shelf life after harvest (days) and recommended holding temperature, by crop. Indicative.
const SHELF_DAYS: Record<Crop, number> = { Tomato: 10, Potato: 90, Onion: 120, Guava: 8, Kinnow: 40, Mango: 7 };
const HOLD_TEMP: Record<Crop, string> = { Tomato: "12 to 15 °C", Potato: "8 to 10 °C", Onion: "25 to 30 °C, dry", Guava: "8 to 10 °C", Kinnow: "5 to 8 °C", Mango: "12 to 14 °C" };
// A lot is delayed when it sits at one stage for more than this share of its crop's shelf life.
const DELAY_SHARE = 0.25;

type Freshness = "Fresh" | "Use soon" | "Expiring" | "Expired";
const FRESH_TONE: Record<Freshness, "good" | "warn" | "bad" | "neutral"> = { Fresh: "good", "Use soon": "warn", Expiring: "bad", Expired: "bad" };

interface LotView {
  lot: InventoryLot;
  ageDays: number;
  shelfLeft: number;
  freshness: Freshness;
  dwellH: number;
  delayed: boolean;
  value: number;
  location: string;
  nextStep: string;
  farmer: string;
  qc: string;
}

function describe(l: InventoryLot): LotView {
  const harvested = l.history[0]?.at ?? l.created_on;
  const ageDays = Math.max(0, Math.round((TODAY.getTime() - new Date(harvested).getTime()) / 86400000));
  const shelfLeft = SHELF_DAYS[l.crop] - ageDays;
  const share = shelfLeft / SHELF_DAYS[l.crop];
  const dwellH = Math.max(0, Math.round((TODAY.getTime() - new Date(l.updated_on).getTime()) / 3600000));
  const idx = STAGE_ORDER.indexOf(l.stage);
  const ph = l.packhouse_id ? packhouseById(l.packhouse_id) : undefined;
  const order = l.order_id ? orders.find((o) => o.order_id === l.order_id) : undefined;
  const buyer = order ? buyerById(order.buyer_id) : undefined;
  const location =
    l.stage === "Harvested" ? `${pgById(l.pg_id)?.name ?? "PG"} collection point`
    : l.stage === "Dispatched" ? `In transit to ${buyer?.hq_city ?? "buyer"}`
    : l.stage === "Delivered to Buyer" ? `${buyer?.name ?? "Buyer"}${buyer ? `, ${buyer.hq_city}` : ""}`
    : ph ? `${ph.name}, ${ph.district}` : "Packhouse (not assigned)";
  const next = ["Move to packhouse", "Grade and run quality check", "Pack in Haryana Fresh packaging", "Dispatch to buyer", "Confirm delivery", "Complete"][idx] ?? "-";
  return {
    lot: l, ageDays, shelfLeft,
    freshness: shelfLeft <= 0 ? "Expired" : share <= 0.2 || shelfLeft <= 2 ? "Expiring" : share <= 0.5 ? "Use soon" : "Fresh",
    dwellH, delayed: l.stage !== "Delivered to Buyer" && dwellH > SHELF_DAYS[l.crop] * 24 * DELAY_SHARE,
    value: l.quantity_qtl * BASE_PRICE_PER_QTL[l.crop] * GRADE_FACTOR[l.grade],
    location, nextStep: next,
    farmer: farmerById(l.farmer_id)?.name ?? l.farmer_id,
    qc: qualityStatus(l.stage).qc,
  };
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export default function InventoryModule() {
  const { role } = useRole();
  const { t } = useLang();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [f, setF] = useState({ q: "", stage: "", crop: "", grade: "", district: "", packhouse: "", fresh: "", delayedOnly: false });

  const scoped = useMemo<InventoryLot[]>(() => {
    if (role.id === "farmer") return lotsByFarmer(role.scopedFarmerId ?? "HRF-00001");
    if (role.id === "pg_manager") return lotsByPg(role.scopedPgId ?? "PG-001");
    if (role.id === "packhouse") return lotsByPackhouse(role.scopedPackhouseId ?? "PH-01");
    if (role.id === "buyer") {
      const orderIds = new Set(ordersByBuyer(role.scopedBuyerId ?? "BYR-001").map((o) => o.order_id));
      return inventoryLots.filter((l) => l.order_id && orderIds.has(l.order_id));
    }
    return inventoryLots;
  }, [role]);

  const views = useMemo(() => scoped.map(describe), [scoped]);
  const rows = views.filter((v) => {
    const l = v.lot;
    return (
      (!f.stage || l.stage === f.stage) && (!f.crop || l.crop === f.crop) && (!f.grade || l.grade === f.grade) && (!f.district || l.district === f.district) &&
      (!f.packhouse || l.packhouse_id === f.packhouse) && (!f.fresh || v.freshness === f.fresh) && (!f.delayedOnly || v.delayed) &&
      (!f.q || l.lot_id.toLowerCase().includes(f.q.toLowerCase()) || (l.order_id ?? "").toLowerCase().includes(f.q.toLowerCase()) || v.farmer.toLowerCase().includes(f.q.toLowerCase()))
    );
  });

  const k = useMemo(() => {
    const qty = rows.reduce((s, v) => s + v.lot.quantity_qtl, 0);
    const inPipe = rows.filter((v) => v.lot.stage !== "Delivered to Buyer");
    return {
      qty,
      value: rows.reduce((s, v) => s + v.value, 0),
      pipeline: inPipe.length,
      pipelineQty: inPipe.reduce((s, v) => s + v.lot.quantity_qtl, 0),
      delayed: rows.filter((v) => v.delayed).length,
      expiring: inPipe.filter((v) => v.freshness === "Expiring" || v.freshness === "Expired").length,
      age: avg(inPipe.map((v) => v.ageDays)),
      qcPass: rows.length ? Math.round((rows.filter((v) => v.qc === "QC passed").length / rows.length) * 100) : 0,
      delivered: rows.filter((v) => v.lot.stage === "Delivered to Buyer").length,
      gradeA: rows.length ? Math.round((rows.filter((v) => v.lot.grade === "Grade A (Premium)").length / rows.length) * 100) : 0,
      sold: rows.filter((v) => v.lot.order_id).length,
    };
  }, [rows]);

  const byStage = STAGE_ORDER.map((s, i) => ({ stage: s.replace(" at Packhouse", "").replace(" to Buyer", ""), full: s, n: rows.filter((v) => v.lot.stage === s).length, qtl: rows.filter((v) => v.lot.stage === s).reduce((a, v) => a + v.lot.quantity_qtl, 0), fill: STAGE_COLOR[i] }));
  const crops = [...new Set(rows.map((v) => v.lot.crop))];
  const cropStage = crops.map((c) => ({ crop: t(c), ...Object.fromEntries(STAGE_ORDER.map((s) => [s, rows.filter((v) => v.lot.crop === c && v.lot.stage === s).reduce((a, v) => a + v.lot.quantity_qtl, 0)])) }));
  const fresh = (["Fresh", "Use soon", "Expiring", "Expired"] as Freshness[]).map((x) => ({ name: x, value: rows.filter((v) => v.freshness === x).length })).filter((x) => x.value);
  const ageBuckets = [["0-3 days", 0, 3], ["4-7 days", 4, 7], ["8-14 days", 8, 14], ["Over 14 days", 15, 9999]].map(([name, lo, hi]) => ({ name: name as string, n: rows.filter((v) => v.ageDays >= (lo as number) && v.ageDays <= (hi as number)).length }));
  const transitions = STAGE_ORDER.slice(1).map((s, i) => {
    const hours = rows.flatMap((v) => {
      const a = v.lot.history.find((h) => h.stage === STAGE_ORDER[i]);
      const b = v.lot.history.find((h) => h.stage === s);
      return a && b ? [(new Date(b.at).getTime() - new Date(a.at).getTime()) / 3600000] : [];
    });
    return { step: `${STAGE_ORDER[i].split(" ")[0]} to ${s.split(" ")[0]}`, hours: Math.round(avg(hours) * 10) / 10 };
  });
  const byPlace = [...new Set(rows.map((v) => v.lot.packhouse_id ?? "none"))].map((id) => ({ place: id === "none" ? "Not at a packhouse" : packhouseById(id)?.name.replace(" Pack House", "") ?? id, qtl: rows.filter((v) => (v.lot.packhouse_id ?? "none") === id).reduce((s, v) => s + v.lot.quantity_qtl, 0) }));

  const isOversight = role.id === "pmu" || role.id === "admin";
  const sel = (v: string, set: (x: string) => void, opts: string[], all: string) => (
    <select className="input" value={v} onChange={(e) => set(e.target.value)}><option value="">{t(all)}</option>{opts.map((o) => <option key={o}>{o}</option>)}</select>
  );

  return (
    <div>
      <PageHeader
        title={isOversight ? "Value-Chain Inventory - Aggregate View" : "Inventory & Lot Tracking"}
        subtitle="Every lot from farm harvest through packhouse grading, packing and dispatch: where it is, how fresh it is, what is delayed and what happens next"
        icon={<Boxes size={20} />}
      />

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3 mb-4">
        {byStage.map((s) => {
          const Icon = STAGE_ICON[s.full];
          return (
            <button key={s.full} onClick={() => setF({ ...f, stage: f.stage === s.full ? "" : s.full })} className={`card card-pad text-left transition-shadow ${f.stage === s.full ? "ring-2 ring-gt-purple" : ""}`}>
              <div className="flex items-center gap-1.5 text-muted mb-1"><Icon size={14} /><span className="text-[11px] font-semibold uppercase tracking-wide">{t(s.full)}</span></div>
              <div className="text-xl font-bold text-ink">{s.n}</div>
              <div className="text-[11px] text-muted">{s.qtl.toLocaleString("en-IN")} Qtl</div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3 mb-4">
        <StatCard label="Lots tracked" value={String(rows.length)} sub={`${k.qty.toLocaleString("en-IN")} Qtl`} />
        <StatCard label="Estimated value" value={formatINR(k.value)} sub="At reference prices" />
        <StatCard label="In pipeline" value={String(k.pipeline)} sub={`${k.pipelineQty.toLocaleString("en-IN")} Qtl`} />
        <StatCard label="Delayed lots" value={String(k.delayed)} tone={k.delayed ? "bad" : "good"} sub="Idle over a quarter of shelf life" />
        <StatCard label="Freshness at risk" value={String(k.expiring)} tone={k.expiring ? "warn" : "good"} sub="Expiring or expired" />
        <StatCard label="Avg. lot age" value={`${k.age.toFixed(1)} days`} sub="Since harvest, in pipeline" />
        <StatCard label="QC pass rate" value={`${k.qcPass}%`} tone="good" sub={`${k.gradeA}% Grade A`} />
        <StatCard label="Sold" value={`${k.sold} of ${rows.length}`} sub={`${k.delivered} delivered`} />
      </div>

      <Card className="mb-4">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
          <div className="relative col-span-2"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input className="input !pl-8" placeholder={t("Lot, order or farmer")} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div>
          {sel(f.stage, (v) => setF({ ...f, stage: v }), STAGE_ORDER, "All stages")}
          {sel(f.crop, (v) => setF({ ...f, crop: v }), CROPS, "All crops")}
          {sel(f.grade, (v) => setF({ ...f, grade: v }), GRADES, "All grades")}
          {sel(f.district, (v) => setF({ ...f, district: v }), DISTRICTS, "All districts")}
          {sel(f.fresh, (v) => setF({ ...f, fresh: v }), ["Fresh", "Use soon", "Expiring", "Expired"], "Any freshness")}
          <label className="flex items-center gap-2 text-xs text-ink"><input type="checkbox" checked={f.delayedOnly} onChange={(e) => setF({ ...f, delayedOnly: e.target.checked })} /> {t("Delayed only")}</label>
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mb-4">
        <ChartCard title="Quantity by crop and stage" subtitle="Qtl" className="xl:col-span-2" rows={cropStage as unknown as Record<string, unknown>[]} filename="quantity-by-crop-and-stage"><ResponsiveContainer width="100%" height={250}>
            <BarChart data={cropStage}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="crop" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {STAGE_ORDER.map((s, i) => <Bar isAnimationActive={false} key={s} dataKey={s} stackId="a" fill={STAGE_COLOR[i]} name={t(s)} />)}
            </BarChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Freshness" subtitle="Shelf life left, by lot" rows={fresh as unknown as Record<string, unknown>[]} filename="freshness"><ResponsiveContainer width="100%" height={250}>
            <PieChart>
              <Pie data={fresh} dataKey="value" nameKey="name" innerRadius={45} outerRadius={80} isAnimationActive={false}>
                {fresh.map((x) => <Cell key={x.name} fill={{ Fresh: "#16A34A", "Use soon": "#F5A623", Expiring: "#EC6B24", Expired: "#DC2626" }[x.name]} />)}
              </Pie>
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Lot age since harvest" rows={ageBuckets as unknown as Record<string, unknown>[]} filename="lot-age-since-harvest"><ResponsiveContainer width="100%" height={210}>
            <BarChart data={ageBuckets}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Bar isAnimationActive={false} dataKey="n" name="Lots" fill="#4E2A84" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Average time between stages" subtitle="Hours" rows={transitions as unknown as Record<string, unknown>[]} filename="average-time-between-stages"><ResponsiveContainer width="100%" height={210}>
            <BarChart data={transitions} layout="vertical" margin={{ left: 30 }}>
              <XAxis type="number" tick={{ fontSize: 10 }} />
              <YAxis type="category" dataKey="step" width={130} tick={{ fontSize: 9 }} />
              <Tooltip content={<ChartTooltip />} />
              <Bar isAnimationActive={false} dataKey="hours" name="Hours" fill="#EC6B24" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Quantity by location" subtitle="Qtl at each packhouse" rows={byPlace as unknown as Record<string, unknown>[]} filename="quantity-by-location"><ResponsiveContainer width="100%" height={210}>
            <BarChart data={byPlace}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="place" tick={{ fontSize: 9 }} interval={0} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Bar isAnimationActive={false} dataKey="qtl" name="Qtl" fill="#7B5AA6" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer></ChartCard>
      </div>

      <Card>
        <SectionHeader title="Lots" subtitle={`${rows.length} lot(s). Open a row for the full description.`} right={<CsvButton filename="lots" rows={rows.map((v) => ({ Lot: v.lot.lot_id, Crop: v.lot.crop, Grade: v.lot.grade, "Qty Qtl": v.lot.quantity_qtl, "Est. value Rs": Math.round(v.value), Farmer: v.farmer, PG: pgById(v.lot.pg_id)?.name ?? "", Stage: v.lot.stage, Location: v.location, "Age days": v.ageDays, Freshness: v.freshness, Delayed: v.delayed ? "Yes" : "No", Order: v.lot.order_id ?? "" }))} />} />
        {rows.length === 0 ? (
          <EmptyState icon={<Boxes size={22} />} title="No lots to show" body="Inventory lots will appear here once produce is harvested and enters the value chain." />
        ) : (
          <Table>
            <thead>
              <tr><Th>Lot</Th><Th>Crop / Grade</Th><Th>Qty (Qtl)</Th><Th>Est. value</Th><Th>Farmer</Th><Th>Location</Th><Th>Age</Th><Th>Freshness</Th><Th>Stage</Th></tr>
            </thead>
            <tbody>
              {rows.map((v) => {
                const l = v.lot;
                const isOpen = expanded === l.lot_id;
                const Icon = STAGE_ICON[l.stage];
                const order = l.order_id ? orders.find((o) => o.order_id === l.order_id) : undefined;
                const listing = l.listing_id ? listingById(l.listing_id) : undefined;
                const plan = cropPlans.find((p) => p.plan_id === l.plan_id);
                return (
                  <Fragment key={l.lot_id}>
                    <tr>
                      <Td className="font-medium">
                        <button onClick={() => setExpanded(isOpen ? null : l.lot_id)} className="inline-flex items-center gap-1 hover:text-gt-purple">
                          {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {l.lot_id}
                        </button>
                        {v.delayed && <div className="mt-0.5"><Badge tone="bad">Delayed</Badge></div>}
                      </Td>
                      <Td>{t(l.crop)}<div className="subtle text-[11px]">{l.grade}</div></Td>
                      <Td>{l.quantity_qtl}</Td>
                      <Td className="text-xs">{formatINR(v.value)}</Td>
                      <Td className="text-xs">{v.farmer}<div className="subtle text-[11px]">{pgById(l.pg_id)?.name}</div></Td>
                      <Td className="text-xs">{v.location}</Td>
                      <Td className="text-xs">{v.ageDays} d</Td>
                      <Td><Badge tone={FRESH_TONE[v.freshness]}>{v.freshness}</Badge><div className="subtle text-[11px]">{v.shelfLeft > 0 ? `${v.shelfLeft} d left` : "past shelf life"}</div></Td>
                      <Td><Badge tone={STAGE_TONE[l.stage]}><Icon size={12} /> {t(l.stage)}</Badge></Td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={9} className="bg-surface px-4 py-4 border-b border-border/70">
                          <p className="text-sm text-ink leading-relaxed mb-3">
                            <b>{l.quantity_qtl} Qtl</b> of <b>{l.grade}</b> {l.crop} grown by <b>{v.farmer}</b>{plan ? ` (${plan.season} ${plan.year} crop plan, ${plan.area_acres} acres)` : ""} and pooled by {pgById(l.pg_id)?.name}.
                            It is now at <b>{t(l.stage)}</b>: {v.location.toLowerCase().startsWith("in transit") ? v.location.toLowerCase() : `at ${v.location}`}. It is {v.ageDays} day(s) from harvest with about {Math.max(0, v.shelfLeft)} day(s) of shelf life left.
                            {order ? ` It is committed to order ${order.order_id} (${order.channel}, Rs ${order.agreed_price_per_qtl}/Qtl, ${order.status}).` : " It has no buyer order yet."}
                            {l.stage !== "Delivered to Buyer" ? ` Next step: ${v.nextStep.toLowerCase()}.` : ""}
                          </p>
                          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3 mb-4 text-sm">
                            {[
                              ["Packhouse", l.packhouse_id ? packhouseById(l.packhouse_id)?.name ?? l.packhouse_id : "Not assigned"],
                              ["District", l.district],
                              ["Quality check", v.qc],
                              ["Packaging", qualityStatus(l.stage).packaging],
                              ["Hold at", HOLD_TEMP[l.crop]],
                              ["Time at this stage", `${v.dwellH} h${v.delayed ? " (over limit)" : ""}`],
                              ["Listing", listing ? `${listing.listing_id} · ${listing.format}` : "Not listed"],
                              ["Order", order ? order.order_id : "-"],
                              ["Buyer", order ? buyerById(order.buyer_id)?.name ?? "-" : "-"],
                              ["Estimated value", formatINR(v.value)],
                              ["Last updated", formatDateTime(l.updated_on)],
                              ["Created", formatDateTime(l.created_on)],
                            ].map(([a, b]) => <div key={a}><div className="subtle text-[11px]">{t(a)}</div><div className="font-medium text-ink text-xs">{b}</div></div>)}
                          </div>
                          <SectionHeader title="Lot Movement History" subtitle={`${l.lot_id} · ${l.history.length} step(s)`} right={<Link to={`/traceability?lot=${l.lot_id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-gt-purple hover:underline"><ScanSearch size={13} /> {t("Full farm-to-buyer trace")}</Link>} />
                          <ol className="relative border-l-2 border-border ml-1.5 space-y-3">
                            {l.history.map((h, i) => {
                              const HIcon = STAGE_ICON[h.stage];
                              const prev = l.history[i - 1];
                              const took = prev ? Math.round((new Date(h.at).getTime() - new Date(prev.at).getTime()) / 360000) / 10 : null;
                              return (
                                <li key={i} className="ml-4">
                                  <span className="absolute -ml-[23px] mt-0.5 grid place-items-center w-5 h-5 rounded-full bg-white border-2 border-gt-purple text-gt-purple"><HIcon size={11} /></span>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-semibold text-ink">{t(h.stage)}</span>
                                    <span className="subtle text-xs">{formatDateTime(h.at)}</span>
                                    <span className="subtle text-xs">· by {h.by}</span>
                                    {took !== null && <span className="subtle text-xs">· {took} h after previous step</span>}
                                  </div>
                                  <p className="text-xs text-muted mt-0.5">{h.remark}</p>
                                </li>
                              );
                            })}
                          </ol>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
