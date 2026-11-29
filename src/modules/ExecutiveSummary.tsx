import { useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend, LineChart, Line } from "recharts";
import { Users, Sprout, ShoppingCart, Warehouse, HandCoins, ShieldCheck } from "lucide-react";
import { Card, IllustrativeTag, PageHeader, SectionHeader } from "../components/ui";
import { OutcomeKpiRow } from "../components/OutcomeKpis";
import {
  auctions, benefitRecords, cropPlans, DISTRICTS, farmerMembers, inventoryLots, listingById, listings, orders, producerGroups,
} from "../data/seed";
import { SEEDED_ASSETS } from "../data/registry";
import { getAdapterStatuses } from "../lib/adapters";
import { assetDetail } from "../lib/assetDetail";
import { qualityStatus } from "../lib/intelligence";
import { formatINR } from "../lib/format";
import { useRegistry } from "../lib/registryStore";
import { useLang } from "../lib/i18n";
import { ChartCard, ChartTooltip, Sparkline } from "../components/charts";

const COLORS = ["#4E2A84", "#EC6B24", "#16A34A", "#2563EB", "#F5A623", "#A6266E", "#0F766E"];

function Kpi({ label, value, sub, spark }: { label: string; value: string; sub?: string; spark?: number[] }) {
  const { t } = useLang();
  return (
    <div className="rounded-lg border border-border bg-white px-3 py-2.5">
      <div className="subtle text-[11px] leading-snug">{t(label)}</div>
      <div className="flex items-end justify-between gap-2">
        <div className="text-lg font-bold text-ink leading-tight mt-0.5 tabular-nums">{value}</div>
        {spark && <Sparkline data={spark} width={64} height={22} />}
      </div>
      {sub && <div className="text-[11px] text-muted mt-0.5">{t(sub)}</div>}
    </div>
  );
}

function KpiGroup({ title, icon: Icon, children }: { title: string; icon: typeof Users; children: React.ReactNode }) {
  const { t } = useLang();
  return (
    <Card>
      <div className="flex items-center gap-2 mb-3">
        <div className="grid place-items-center w-8 h-8 rounded-lg bg-gt-purple/10 text-gt-purple"><Icon size={16} /></div>
        <h3 className="section-title text-sm">{t(title)}</h3>
      </div>
      <div className="grid grid-cols-2 gap-2">{children}</div>
    </Card>
  );
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");

// One-screen executive summary: coverage, production, market, infrastructure, benefits, systems.
export default function ExecutiveSummary() {
  const { t } = useLang();
  const registry = useRegistry();
  const k = useMemo(() => {
    const active = farmerMembers.filter((f) => f.affiliation_status === "Active").length;
    const women = farmerMembers.filter((f) => f.gender === "Female").length;
    const area = farmerMembers.reduce((s, f) => s + f.land_holding_acres, 0);
    const completeness = Math.round(farmerMembers.reduce((s, f) => s + f.data_completeness_pct, 0) / farmerMembers.length);
    const production = cropPlans.reduce((s, p) => s + p.expected_yield_qtl, 0);
    const live = orders.filter((o) => o.status !== "Cancelled");
    const gmv = live.reduce((s, o) => s + o.quantity_qtl * o.agreed_price_per_qtl, 0);
    const delivered = orders.filter((o) => o.status === "Delivered").length;
    const disputed = orders.filter((o) => o.status === "Disputed").length;
    const assets = SEEDED_ASSETS.concat(registry.assets).filter((a) => a.type !== "APMC Mandi");
    const operational = assets.filter((a) => a.status === "Operational");
    const util = operational.map((a) => assetDetail(a).utilisation_pct).filter((u) => u > 0);
    const handling = assets.filter((a) => a.type !== "Cold Storage").reduce((s, a) => s + (Number(a.capacity_mt) || 0), 0);
    const storage = assets.filter((a) => a.type === "Cold Storage").reduce((s, a) => s + (Number(a.capacity_mt) || 0), 0);
    const qcPassed = inventoryLots.filter((l) => qualityStatus(l.stage).qc === "QC passed").length;
    const disbursed = benefitRecords.reduce((s, b) => s + (b.amount_disbursed ?? 0), 0);
    const pending = benefitRecords.filter((b) => b.status === "Applied" || b.status === "Under Verification").length;
    const decided = benefitRecords.filter((b) => b.status !== "Applied" && b.status !== "Under Verification");
    const approved = decided.filter((b) => b.status !== "Rejected").length;
    const adapters = getAdapterStatuses();
    return {
      active, women, area, completeness, production, live, gmv, delivered, disputed, assets, operational, util, handling, storage, qcPassed, disbursed, pending, decided, approved, adapters,
      captured: registry.surveys.filter((s) => s.status === "Submitted").length,
    };
  }, [registry]);

  // Cumulative series by date, for the small trend lines on the tiles.
  const orderDays = [...new Set(orders.map((o) => o.placed_on))].sort();
  const cumGmv = orderDays.map((d) => k.live.filter((o) => o.placed_on <= d).reduce((s, o) => s + o.quantity_qtl * o.agreed_price_per_qtl, 0));
  const cumDelivered = orderDays.map((d) => orders.filter((o) => o.status === "Delivered" && o.placed_on <= d).length);
  const claimDays = [...new Set(benefitRecords.map((b) => b.applied_on))].sort();
  const cumClaims = claimDays.map((d) => benefitRecords.filter((b) => b.applied_on <= d).length);
  const disbDays = [...new Set(benefitRecords.filter((b) => b.disbursed_on).map((b) => b.disbursed_on as string))].sort();
  const cumDisb = disbDays.map((d) => benefitRecords.filter((b) => b.disbursed_on && b.disbursed_on <= d).reduce((s, b) => s + (b.amount_disbursed ?? 0), 0));
  const district = DISTRICTS.map((d) => {
    const dOrders = k.live.filter((o) => listingById(o.listing_id)?.district === d);
    return {
      district: d,
      farmers: farmerMembers.filter((f) => f.district === d).length,
      production: Math.round(cropPlans.filter((p) => farmerMembers.find((f) => f.farmer_id === p.farmer_id)?.district === d).reduce((s, p) => s + p.expected_yield_qtl, 0)),
      gmvL: Math.round(dOrders.reduce((s, o) => s + o.quantity_qtl * o.agreed_price_per_qtl, 0) / 1000) / 100,
    };
  });
  const cropMix = [...new Set(cropPlans.map((p) => p.crop))].map((crop) => ({ name: crop, value: cropPlans.filter((p) => p.crop === crop).reduce((s, p) => s + p.expected_yield_qtl, 0) }));
  const orderStatus = ["Placed", "Confirmed", "In Transit", "Delivered", "Disputed", "Cancelled"].map((s) => ({ status: t(s), count: orders.filter((o) => o.status === s).length }));
  const weekly = Object.entries(
    k.live.reduce<Record<string, number>>((m, o) => {
      m[o.placed_on] = (m[o.placed_on] ?? 0) + o.quantity_qtl * o.agreed_price_per_qtl;
      return m;
    }, {})
  ).sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day: day.slice(5), valueK: Math.round(v / 1000) }));
  const benefitStatus = ["Applied", "Under Verification", "Sanctioned", "Disbursed", "Rejected"].map((s) => ({ name: t(s), value: benefitRecords.filter((b) => b.status === s).length }));

  return (
    <div>
      <PageHeader title="Executive summary" subtitle="Programme coverage, production, market linkage, infrastructure and beneficiary services on one page" icon={<ShieldCheck size={20} />} />
      <div className="mb-3"><IllustrativeTag /></div>

      <OutcomeKpiRow />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mb-4">
        <KpiGroup title="Farmers and coverage" icon={Users}>
          <Kpi label="Registered farmers" value={String(farmerMembers.length + k.captured)} sub={`${k.captured} newly registered`} />
          <Kpi label="Active members" value={pct(k.active, farmerMembers.length)} sub={`${k.active} farmers`} />
          <Kpi label="Women farmers" value={pct(k.women, farmerMembers.length)} sub={`${k.women} farmers`} />
          <Kpi label="Producer Groups" value={String(producerGroups.length)} sub={`${DISTRICTS.length} districts`} />
          <Kpi label="Land under PGs" value={`${Math.round(k.area).toLocaleString("en-IN")} acres`} />
          <Kpi label="Avg. data completeness" value={`${k.completeness}%`} />
        </KpiGroup>
        <KpiGroup title="Production and market" icon={ShoppingCart}>
          <Kpi label="Expected production" value={`${Math.round(k.production).toLocaleString("en-IN")} Qtl`} sub="All 2026-27 crop plans" />
          <Kpi label="Marketplace value" value={formatINR(k.gmv)} sub={`${k.live.length} live orders`} spark={cumGmv} />
          <Kpi label="Order fulfilment" value={pct(k.delivered, k.live.length)} sub={`${k.delivered} delivered`} spark={cumDelivered} />
          <Kpi label="Disputed orders" value={String(k.disputed)} />
          <Kpi label="Active listings" value={String(listings.filter((l) => l.status === "Active").length)} />
          <Kpi label="Open auctions" value={String(auctions.filter((a) => a.status === "Open").length)} />
        </KpiGroup>
        <KpiGroup title="Value-chain infrastructure" icon={Warehouse}>
          <Kpi label="Operational assets" value={`${k.operational.length} of ${k.assets.length}`} sub="Excluding mandis" />
          <Kpi label="Avg. utilisation" value={k.util.length ? `${Math.round(k.util.reduce((a, b) => a + b, 0) / k.util.length)}%` : "-"} sub="Illustrative" />
          <Kpi label="Handling capacity" value={`${k.handling.toLocaleString("en-IN")} MT/day`} />
          <Kpi label="Cold storage" value={`${k.storage.toLocaleString("en-IN")} MT`} />
          <Kpi label="Lots in pipeline" value={String(inventoryLots.filter((l) => l.stage !== "Delivered to Buyer").length)} />
          <Kpi label="QC pass rate" value={pct(k.qcPassed, inventoryLots.length)} />
        </KpiGroup>
        <KpiGroup title="Beneficiary services" icon={HandCoins}>
          <Kpi label="Benefit claims" value={String(benefitRecords.length)} spark={cumClaims} />
          <Kpi label="Amount disbursed" value={formatINR(k.disbursed)} spark={cumDisb} />
          <Kpi label="Pending claims" value={String(k.pending)} />
          <Kpi label="Approval rate" value={pct(k.approved, k.decided.length)} sub="Of decided claims" />
        </KpiGroup>
        <KpiGroup title="Systems" icon={Sprout}>
          <Kpi label="Integrations healthy" value={`${k.adapters.filter((a) => a.status === "Success").length} of ${k.adapters.length}`} sub="Simulated" />
          <Kpi label="Failed syncs" value={String(k.adapters.filter((a) => a.status === "Failed").length)} />
        </KpiGroup>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <ChartCard title="District performance" subtitle="Expected production (Qtl) and marketplace value (Rs lakh)" rows={district as unknown as Record<string, unknown>[]} filename="district-performance"><ResponsiveContainer width="100%" height={260}>
            <BarChart data={district}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="district" tick={{ fontSize: 11 }} />
              <YAxis yAxisId="l" tick={{ fontSize: 11 }} />
              <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11 }} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar isAnimationActive={false} yAxisId="l" dataKey="production" name={t("Expected production")} fill="#4E2A84" radius={[4, 4, 0, 0]} />
              <Bar isAnimationActive={false} yAxisId="r" dataKey="gmvL" name={t("Marketplace value")} fill="#EC6B24" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Crop mix" subtitle="Share of expected production" rows={cropMix as unknown as Record<string, unknown>[]} filename="crop-mix"><ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie data={cropMix} dataKey="value" nameKey="name" innerRadius={55} outerRadius={95} paddingAngle={2} isAnimationActive={false}>
                {cropMix.map((c, i) => <Cell key={c.name} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip formatter={(v: number) => `${Math.round(v).toLocaleString("en-IN")} Qtl`} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Order value by day" subtitle="Rs thousand, live orders" rows={weekly as unknown as Record<string, unknown>[]} filename="order-value-by-day"><ResponsiveContainer width="100%" height={240}>
            <LineChart data={weekly}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="day" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip content={<ChartTooltip />} />
              <Line isAnimationActive={false} type="monotone" dataKey="valueK" name="Rs '000" stroke="#4E2A84" strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Orders and benefit claims by status" subtitle="Left: orders. Right: benefit claims.">
          <div className="grid grid-cols-2 gap-2">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={orderStatus} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" tick={{ fontSize: 10 }} allowDecimals={false} />
                <YAxis type="category" dataKey="status" tick={{ fontSize: 10 }} width={70} />
                <Tooltip content={<ChartTooltip />} />
                <Bar isAnimationActive={false} dataKey="count" fill="#7B5AA6" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
            <ResponsiveContainer width="100%" height={240}>
              <PieChart>
                <Pie data={benefitStatus} dataKey="value" nameKey="name" outerRadius={75} isAnimationActive={false}>
                  {benefitStatus.map((b, i) => <Cell key={b.name} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: 10 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
