import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CircleMarker, Polyline, Popup, Tooltip as MapTooltip } from "react-leaflet";
import { ScanSearch, Sprout, Users, Warehouse, BadgeCheck, Truck, Store, Receipt, HandCoins, CheckCircle2, Circle, QrCode, Search } from "lucide-react";
import { Badge, Card, EmptyState, PageHeader, SectionHeader, StatCard, Table, Td, Th } from "../components/ui";
import { BaseMap, FitBounds, toTuple } from "../components/map/MapKit";
import {
  benefitRecords, buyerById, cropPlans, farmerById, inventoryLots, landParcels, listingById, orders, packhouseById, pgById, transactions, TODAY,
} from "../data/seed";
import { SEEDED_ASSETS } from "../data/registry";
import type { InventoryLot } from "../data/types";
import type { LatLng } from "../data/haryanaMaster";
import { haversineMeters, seededFarmerHome } from "../lib/geo";
import { qualityStatus } from "../lib/intelligence";
import { formatDate, formatDateTime } from "../lib/format";
import { useLang } from "../lib/i18n";

// Buyer head-office towns, used as the delivery end of the journey. Approximate coordinates.
const BUYER_CITY: Record<string, LatLng> = {
  Gurugram: { lat: 28.4595, lng: 77.0266 },
  Chandigarh: { lat: 30.7333, lng: 76.7794 },
  "Delhi NCR": { lat: 28.6139, lng: 77.209 },
  Delhi: { lat: 28.7041, lng: 77.1025 },
};

interface Step {
  key: string;
  label: string;
  icon: typeof Sprout;
  done: boolean;
  detail: string;
  at?: string;
}

function findLot(query: string): InventoryLot | undefined {
  const q = query.trim().toUpperCase().replace(/^HF-/, "");
  if (!q) return undefined;
  return inventoryLots.find((l) => l.lot_id === q) ?? inventoryLots.find((l) => l.order_id === q);
}

export default function TraceabilityModule() {
  const [params] = useSearchParams();
  const { t } = useLang();
  const [query, setQuery] = useState(params.get("lot") ?? "LOT-00028");
  const [active, setActive] = useState(params.get("lot") ?? "LOT-00028");
  const lot = findLot(active);

  const stats = useMemo(() => {
    const withOrder = inventoryLots.filter((l) => l.order_id).length;
    const delivered = inventoryLots.filter((l) => l.stage === "Delivered to Buyer").length;
    const qcPassed = inventoryLots.filter((l) => qualityStatus(l.stage).qc === "QC passed").length;
    const fullChain = inventoryLots.filter((l) => l.plan_id && l.farmer_id && l.packhouse_id && l.order_id).length;
    return { total: inventoryLots.length, withOrder, delivered, qcPassed, fullChain };
  }, []);

  return (
    <div>
      <PageHeader title="Product traceability" subtitle="Trace any lot from the farmer's field to the buyer: crop plan, Producer Group, packhouse, quality check, order and payment" icon={<ScanSearch size={20} />} />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        <StatCard label="Lots tracked" value={String(stats.total)} />
        <StatCard label="Linked to an order" value={`${Math.round((stats.withOrder / stats.total) * 100)}%`} sub={`${stats.withOrder} lots`} />
        <StatCard label="QC passed" value={String(stats.qcPassed)} tone="good" />
        <StatCard label="Delivered to buyer" value={String(stats.delivered)} />
        <StatCard label="Full farm-to-buyer chain" value={`${Math.round((stats.fullChain / stats.total) * 100)}%`} sub="Farmer, plan, packhouse and order all known" />
      </div>

      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-muted">
            {t("Lot ID, order ID or Haryana Fresh code")}
            <div className="relative mt-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input className="input !pl-8 !w-72" list="hf-lots" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && setActive(query)} placeholder="e.g. LOT-00028 or HF-LOT-00028" />
            </div>
          </label>
          <datalist id="hf-lots">{inventoryLots.map((l) => <option key={l.lot_id} value={l.lot_id}>{`${l.crop} · ${l.stage}`}</option>)}</datalist>
          <button className="btn-primary" onClick={() => setActive(query)}><ScanSearch size={15} /> {t("Trace")}</button>
        </div>
      </Card>

      {!lot ? (
        <Card><EmptyState icon={<ScanSearch size={20} />} title="No lot found" body="Check the lot ID, order ID or Haryana Fresh code." /></Card>
      ) : (
        <LotTrace lot={lot} />
      )}
    </div>
  );
}

function LotTrace({ lot }: { lot: InventoryLot }) {
  const { t } = useLang();
  const farmer = farmerById(lot.farmer_id);
  const plan = cropPlans.find((p) => p.plan_id === lot.plan_id);
  const parcel = plan ? landParcels.find((p) => p.parcel_id === plan.parcel_id) : undefined;
  const pg = pgById(lot.pg_id);
  const listing = lot.listing_id ? listingById(lot.listing_id) : undefined;
  const order = lot.order_id ? orders.find((o) => o.order_id === lot.order_id) : undefined;
  const buyer = order ? buyerById(order.buyer_id) : undefined;
  const ph = lot.packhouse_id ? packhouseById(lot.packhouse_id) : undefined;
  const txns = order ? transactions.filter((x) => x.order_id === order.order_id) : [];
  const benefit = order ? benefitRecords.find((b) => b.linked_order_id === order.order_id && b.farmer_id === lot.farmer_id) : undefined;
  const qc = qualityStatus(lot.stage);
  const stageAt = (s: string) => lot.history.find((h) => h.stage === s)?.at;

  const steps: Step[] = [
    { key: "farm", label: "Farm and crop plan", icon: Sprout, done: !!plan, detail: plan ? `${farmer?.name ?? lot.farmer_id}, ${farmer?.village}, ${farmer?.district}. ${plan.crop} ${plan.season} ${plan.year}, ${plan.area_acres} acres${parcel ? `, survey ${parcel.survey_no}` : ""}` : "No crop plan linked", at: plan?.sowing_date },
    { key: "harvest", label: "Harvest and PG aggregation", icon: Users, done: !!stageAt("Harvested"), detail: `${pg?.name ?? lot.pg_id}. ${lot.quantity_qtl} Qtl pooled at the PG collection point`, at: stageAt("Harvested") },
    { key: "packhouse", label: "Packhouse intake", icon: Warehouse, done: !!stageAt("Received at Packhouse"), detail: ph ? `${ph.name} (${ph.district})` : "Not yet received at a packhouse", at: stageAt("Received at Packhouse") },
    { key: "qc", label: "Grading and quality check", icon: BadgeCheck, done: qc.qc === "QC passed", detail: `${lot.grade} · ${qc.qc}`, at: stageAt("Graded") },
    { key: "pack", label: "Haryana Fresh packing", icon: QrCode, done: qc.packaging === "Haryana Fresh Packed", detail: qc.packaging, at: stageAt("Packed") },
    { key: "order", label: "Marketplace order", icon: Store, done: !!order, detail: order ? `${order.order_id} via ${listing?.listing_id ?? "-"} · ${order.channel} · Rs ${order.agreed_price_per_qtl}/Qtl · ${order.status}` : "Not yet sold", at: order?.placed_on },
    { key: "dispatch", label: "Dispatch and delivery", icon: Truck, done: lot.stage === "Dispatched" || lot.stage === "Delivered to Buyer", detail: buyer && (lot.stage === "Dispatched" || lot.stage === "Delivered to Buyer") ? `${buyer.name}, ${buyer.hq_city}` : order?.status === "Cancelled" ? "Order cancelled, not dispatched" : qc.dispatch, at: stageAt("Delivered to Buyer") ?? stageAt("Dispatched") },
    { key: "payment", label: "Payment recorded", icon: Receipt, done: txns.length > 0, detail: txns.length ? txns.map((x) => `${x.type}: Rs ${x.amount.toLocaleString("en-IN")} (${x.status})`).join(" · ") : "No payment recorded yet", at: txns[0]?.recorded_on },
    { key: "benefit", label: "Benefit / DBT linkage", icon: HandCoins, done: !!benefit, detail: benefit ? `${benefit.scheme} · ${benefit.status}` : "No benefit claim linked to this sale", at: benefit?.applied_on },
  ];
  const completeness = Math.round((steps.filter((s) => s.done).length / steps.length) * 100);

  // Journey: farm, PG collection centre, packhouse, buyer.
  const home = farmer ? seededFarmerHome(farmer) : null;
  const cc = SEEDED_ASSETS.find((a) => a.asset_id === `AST-CC-${lot.pg_id}`);
  const phAsset = lot.packhouse_id ? SEEDED_ASSETS.find((a) => a.asset_id === `AST-${lot.packhouse_id}`) : undefined;
  const buyerLoc = buyer ? BUYER_CITY[buyer.hq_city] : undefined;
  const stops = [
    home && { label: "Farm", point: home, color: "#16A34A" },
    cc && { label: cc.name, point: { lat: cc.lat, lng: cc.lng }, color: "#7B5AA6" },
    phAsset && { label: phAsset.name, point: { lat: phAsset.lat, lng: phAsset.lng }, color: "#4E2A84" },
    buyerLoc && order && order.status !== "Cancelled" && { label: buyer!.name, point: buyerLoc, color: "#EC6B24" },
  ].filter(Boolean) as { label: string; point: LatLng; color: string }[];
  const km = stops.slice(1).reduce((s, x, i) => s + haversineMeters(stops[i].point, x.point) / 1000, 0);
  const harvested = stageAt("Harvested");
  const ageDays = harvested ? Math.max(0, Math.round((TODAY.getTime() - new Date(harvested).getTime()) / 86400000)) : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <SectionHeader
            title={`${lot.crop} lot ${lot.lot_id}`}
            subtitle={`${lot.quantity_qtl} Qtl · ${lot.grade} · ${lot.district}`}
            right={<Badge tone={completeness >= 80 ? "good" : completeness >= 50 ? "warn" : "neutral"}>{completeness}% {t("traceable")}</Badge>}
          />
          <ol className="relative border-l-2 border-border ml-2 space-y-4">
            {steps.map((s) => (
              <li key={s.key} className="ml-5">
                <span className={`absolute -ml-[31px] grid place-items-center w-6 h-6 rounded-full border-2 bg-white ${s.done ? "border-good text-good" : "border-border text-muted"}`}>
                  {s.done ? <CheckCircle2 size={13} /> : <Circle size={10} />}
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  <s.icon size={14} className={s.done ? "text-gt-purple" : "text-muted"} />
                  <span className={`text-sm font-semibold ${s.done ? "text-ink" : "text-muted"}`}>{t(s.label)}</span>
                  {s.at && <span className="subtle text-xs">{s.at.length > 10 ? formatDateTime(s.at) : formatDate(s.at)}</span>}
                </div>
                <p className="text-xs text-muted mt-0.5">{s.detail}</p>
              </li>
            ))}
          </ol>
        </Card>

        <Card>
          <SectionHeader title="Consumer view" subtitle="What a shopper sees on scanning the pack" />
          <div className="rounded-xl border-2 border-dashed border-gt-orange/40 p-4 space-y-2 text-sm">
            <div className="flex items-center gap-2 font-bold text-gt-purple"><QrCode size={18} /> HF-{lot.lot_id}</div>
            <div><span className="subtle text-xs">{t("Product")}:</span> <b>{lot.crop}</b>, {lot.grade}</div>
            <div><span className="subtle text-xs">{t("Grown in")}:</span> {farmer?.village}, {farmer?.district}</div>
            <div><span className="subtle text-xs">{t("Producer Group")}:</span> {pg?.name}</div>
            <div><span className="subtle text-xs">{t("Packed at")}:</span> {ph?.name ?? "-"}</div>
            <div><span className="subtle text-xs">{t("Quality")}:</span> <Badge tone={qc.qc === "QC passed" ? "good" : "warn"}>{qc.qc}</Badge></div>
            {ageDays !== null && <div><span className="subtle text-xs">{t("Days since harvest")}:</span> {ageDays}</div>}
            <p className="text-[11px] text-muted pt-1">{t("Farmer name and exact location are not shown to consumers.")}</p>
          </div>
        </Card>
      </div>

      <Card>
        <SectionHeader title="Journey map" subtitle={`${stops.length} stop(s), about ${Math.round(km)} km in a straight line between stops`} />
        {stops.length ? (
          <BaseMap height={340} fitPoints={stops.map((s) => s.point)} legendTitle="Journey" legend={[{ label: "Farm", color: "#16A34A" }, { label: "PG collection centre", color: "#7B5AA6" }, { label: "Packhouse", color: "#4E2A84" }, { label: "Buyer", color: "#EC6B24" }, { label: "Route (straight line)", color: "#4E2A84", shape: "line" }]}>
            <FitBounds points={stops.map((s) => s.point)} maxZoom={11} />
            {stops.length > 1 && <Polyline positions={stops.map((s) => toTuple(s.point))} pathOptions={{ color: "#4E2A84", weight: 3, dashArray: "6 6" }} />}
            {stops.map((s, i) => (
              <CircleMarker key={i} center={toTuple(s.point)} radius={9} pathOptions={{ color: s.color, fillColor: s.color, fillOpacity: 0.85 }}>
                <MapTooltip permanent direction="top" offset={[0, -8]}>{i + 1}. {s.label}</MapTooltip>
                <Popup>{s.label}</Popup>
              </CircleMarker>
            ))}
          </BaseMap>
        ) : (
          <EmptyState icon={<Truck size={20} />} title="No locations for this lot" body="Locations appear once the farmer and packhouse are mapped." />
        )}
        <p className="subtle text-xs mt-2">{t("Farm location is simulated for seeded farmers. Buyer location is the buyer's head-office town.")}</p>
      </Card>

      <Card>
        <SectionHeader title="Movement log" subtitle="Every stage change recorded against this lot" />
        <Table>
          <thead><tr><Th>Stage</Th><Th>When</Th><Th>By</Th><Th>Remark</Th></tr></thead>
          <tbody>
            {lot.history.map((h, i) => (
              <tr key={i}><Td className="font-medium">{h.stage}</Td><Td className="text-xs">{formatDateTime(h.at)}</Td><Td className="text-xs">{h.by}</Td><Td className="text-xs">{h.remark}</Td></tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
