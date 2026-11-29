import { useMemo, useState } from "react";
import { CircleMarker, Popup } from "react-leaflet";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend } from "recharts";
import { Warehouse, Plus, Pencil, Trash2, Camera, X, Search, Download } from "lucide-react";
import { Badge, Card, EmptyState, IllustrativeTag, PageHeader, SectionHeader, StatCard, Table, Td, Th } from "../components/ui";
import { Field, FormGrid, MultiChip, Select, checkNumber, compressImage, isBlank } from "../components/form";
import { BaseMap, FitBounds, toTuple } from "../components/map/MapKit";
import { PointCapture } from "../components/map/PlotCapture";
import { useRole } from "../lib/role";
import { producerGroups, pgById } from "../data/seed";
import { ASSET_OWNERS, ASSET_STATUSES, ASSET_TYPES, HARYANA_BLOCKS, HARYANA_CENTER, HARYANA_DISTRICTS, type AssetType, type LatLng } from "../data/haryanaMaster";
import { SEEDED_ASSETS, type AssetRecord } from "../data/registry";
import { deleteAsset, upsertAsset, useRegistry } from "../lib/registryStore";
import { inHaryana } from "../lib/geo";
import { assetDetail, utilisationBand } from "../lib/assetDetail";
import { formatINR } from "../lib/format";
import { useLang } from "../lib/i18n";
import { ChartCard, ChartTooltip, Pager, usePaged } from "../components/charts";

export const ASSET_COLORS: Record<AssetType, string> = {
  "Integrated Pack House (Hub)": "#4E2A84",
  "Collection Centre (Spoke)": "#7B5AA6",
  "Cold Storage": "#2563EB",
  "Ripening Chamber": "#F5A623",
  "Processing Unit": "#A6266E",
  "Fulfilment Centre": "#16a34a",
  "APMC Mandi": "#C4304A",
};

export function useAllAssets(): AssetRecord[] {
  const registry = useRegistry();
  return useMemo(() => [...registry.assets, ...SEEDED_ASSETS], [registry.assets]);
}

const UTIL_BANDS = ["Not operating", "Under 60%", "60-80%", "80% and above"];
const CONDITIONS = ["Good", "Fair", "Needs repair"];

type Draft = Omit<AssetRecord, "lat" | "lng"> & { location: LatLng | null };

const blankDraft = (): Draft => ({
  asset_id: `AST-NEW-${Date.now()}`,
  name: "",
  type: "Collection Centre (Spoke)",
  district: "",
  block: "",
  owner: "Producer Group",
  status: "Operational",
  capacity_mt: "",
  commissioned_year: "",
  linked_pg_ids: [],
  scheme: "",
  photo: null,
  source: "captured",
  location_simulated: false,
  utilisation_pct: "",
  investment_inr_lakh: "",
  condition: "Good",
  last_inspection: "",
  manager: "",
  power_backup: "Yes",
  location: null,
});

export default function AssetRegistryModule() {
  const { role } = useRole();
  const { t } = useLang();
  const canEdit = role.id === "pmu" || role.id === "admin";
  const assets = useAllAssets();
  const [f, setF] = useState({ q: "", type: "", district: "", status: "", owner: "", pg: "", band: "", condition: "", showMandis: true });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  const rows = useMemo(() => assets.map((a) => ({ a, d: assetDetail(a) })), [assets]);
  const filtered = rows.filter(({ a, d }) =>
    (!f.q || a.name.toLowerCase().includes(f.q.toLowerCase())) &&
    (!f.type || a.type === f.type) &&
    (!f.district || a.district === f.district) &&
    (!f.status || a.status === f.status) &&
    (!f.owner || a.owner === f.owner) &&
    (!f.pg || a.linked_pg_ids.includes(f.pg)) &&
    (!f.band || utilisationBand(d.utilisation_pct) === f.band) &&
    (!f.condition || d.condition === f.condition) &&
    (f.showMandis || a.type !== "APMC Mandi")
  );
  const paged = usePaged(filtered, 20);
  const infra = filtered.filter(({ a }) => a.type !== "APMC Mandi");
  const operational = infra.filter(({ a }) => a.status === "Operational");
  const utils = operational.map(({ d }) => d.utilisation_pct).filter((u) => u > 0);
  const storageMt = infra.filter(({ a }) => a.type === "Cold Storage").reduce((s, { a }) => s + (Number(a.capacity_mt) || 0), 0);
  const handlingMtDay = infra.filter(({ a }) => a.type !== "Cold Storage").reduce((s, { a }) => s + (Number(a.capacity_mt) || 0), 0);
  const investment = infra.reduce((s, { d }) => s + d.investment_inr_lakh, 0);
  const pgsServed = new Set(infra.flatMap(({ a }) => a.linked_pg_ids)).size;
  const repair = infra.filter(({ d }) => d.condition === "Needs repair").length;
  const throughput = infra.reduce((s, { d }) => s + d.throughput_mt_month, 0);

  const byType = ASSET_TYPES.filter((ty) => ty !== "APMC Mandi").map((ty) => ({ type: ty.replace(" (Hub)", "").replace(" (Spoke)", ""), n: infra.filter(({ a }) => a.type === ty).length, fill: ASSET_COLORS[ty] }));
  const byStatus = ASSET_STATUSES.map((s) => ({ name: t(s), value: infra.filter(({ a }) => a.status === s).length })).filter((s) => s.value);
  const byDistrict = [...new Set(infra.map(({ a }) => a.district))].sort().map((d) => ({
    district: d,
    handling: infra.filter(({ a }) => a.district === d && a.type !== "Cold Storage").reduce((s, { a }) => s + (Number(a.capacity_mt) || 0), 0),
    storage: infra.filter(({ a }) => a.district === d && a.type === "Cold Storage").reduce((s, { a }) => s + (Number(a.capacity_mt) || 0), 0) / 10,
  }));
  const bands = UTIL_BANDS.map((b) => ({ band: b, n: operational.filter(({ d }) => utilisationBand(d.utilisation_pct) === b).length }));

  const open = (a?: AssetRecord) => {
    setErrors({});
    setDraft(a ? { ...a, location: { lat: a.lat, lng: a.lng } } : blankDraft());
    window.scrollTo({ top: 0 });
  };

  const save = () => {
    if (!draft) return;
    const e: Record<string, string | undefined> = {};
    if (isBlank(draft.name)) e.name = "Required.";
    if (isBlank(draft.district)) e.district = "Required.";
    if (!draft.location) e.location = "Capture or enter the asset's location.";
    else if (!inHaryana(draft.location) && draft.type !== "Fulfilment Centre") e.location = "The location is outside Haryana.";
    e.capacity_mt = checkNumber(draft.capacity_mt, { min: 0, maxDecimals: 2 });
    e.commissioned_year = checkNumber(draft.commissioned_year, { min: 1950, max: 2030, whole: true });
    e.utilisation_pct = checkNumber(draft.utilisation_pct ?? "", { min: 0, max: 100, whole: true });
    e.investment_inr_lakh = checkNumber(draft.investment_inr_lakh ?? "", { min: 0, maxDecimals: 2 });
    Object.keys(e).forEach((k) => e[k] === undefined && delete e[k]);
    setErrors(e);
    if (Object.keys(e).length || !draft.location) return;
    const { location, ...rest } = draft;
    upsertAsset({ ...rest, lat: location.lat, lng: location.lng, source: "captured", location_simulated: false });
    setDraft(null);
  };

  const exportCsv = () => {
    const head = ["Asset ID", "Name", "Type", "District", "Block", "Owner", "Status", "Capacity MT", "Utilisation %", "Throughput MT/month", "Investment Rs lakh", "Condition", "Last inspection", "Power backup", "Linked PGs", "Scheme", "Latitude", "Longitude", "Values"];
    const esc = (v: unknown) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = filtered.map(({ a, d }) => [a.asset_id, a.name, a.type, a.district, a.block, a.owner, a.status, a.capacity_mt, d.utilisation_pct, d.throughput_mt_month, d.investment_inr_lakh, d.condition, d.last_inspection, d.power_backup, a.linked_pg_ids.join(" "), a.scheme, a.lat, a.lng, d.illustrative ? "Illustrative" : "Captured"].map(esc).join(","));
    const url = URL.createObjectURL(new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "haryana-fresh-assets.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const center = draft?.location ?? HARYANA_DISTRICTS.find((d) => d.name === draft?.district) ?? HARYANA_CENTER;
  const sel = rows.find(({ a }) => a.asset_id === selected);

  return (
    <div>
      <PageHeader title="Value-Chain Asset Registry" subtitle="Pack houses, collection centres, cold storage, ripening, processing, fulfilment centres and mandis: capacity, utilisation, condition and location" icon={<Warehouse size={20} />} />

      <div className="flex flex-wrap items-center gap-2 mb-3">
        {canEdit && <button className="btn-orange" onClick={() => open()}><Plus size={16} /> {t("Add asset")}</button>}
        <button className="btn-ghost" onClick={exportCsv}><Download size={16} /> {t("Download CSV")}</button>
        <IllustrativeTag label="Seeded asset details illustrative" />
      </div>

      <Card className="mb-4">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
          <div className="relative col-span-2">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input !pl-8" placeholder={t("Search asset name")} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          </div>
          <select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">{t("All asset types")}</option>{ASSET_TYPES.map((x) => <option key={x}>{x}</option>)}</select>
          <select className="input" value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })}><option value="">{t("All districts")}</option>{HARYANA_DISTRICTS.map((d) => <option key={d.name}>{d.name}</option>)}</select>
          <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">{t("All statuses")}</option>{ASSET_STATUSES.map((s) => <option key={s} value={s}>{t(s)}</option>)}</select>
          <select className="input" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}><option value="">{t("All owners")}</option>{ASSET_OWNERS.map((o) => <option key={o}>{o}</option>)}</select>
          <select className="input" value={f.pg} onChange={(e) => setF({ ...f, pg: e.target.value })}><option value="">{t("All Producer Groups")}</option>{producerGroups.map((p) => <option key={p.pg_id} value={p.pg_id}>{p.name}</option>)}</select>
          <select className="input" value={f.band} onChange={(e) => setF({ ...f, band: e.target.value })}><option value="">{t("Any utilisation")}</option>{UTIL_BANDS.map((b) => <option key={b}>{b}</option>)}</select>
          <select className="input" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}><option value="">{t("Any condition")}</option>{CONDITIONS.map((c) => <option key={c}>{c}</option>)}</select>
          <label className="flex items-center gap-2 text-xs text-ink col-span-2"><input type="checkbox" checked={f.showMandis} onChange={(e) => setF({ ...f, showMandis: e.target.checked })} /> {t("Include APMC mandis")}</label>
          <button className="btn-ghost text-xs" onClick={() => setF({ q: "", type: "", district: "", status: "", owner: "", pg: "", band: "", condition: "", showMandis: true })}>{t("Clear filters")}</button>
        </div>
      </Card>

      {draft && (
        <Card className="mb-4">
          <SectionHeader title={assets.some((a) => a.asset_id === draft.asset_id) ? "Edit asset" : "Add asset"} right={<button className="text-muted hover:text-ink" onClick={() => setDraft(null)}><X size={16} /></button>} />
          <div className="space-y-4">
            <FormGrid>
              <Field label="Asset name" required error={errors.name}><input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
              <Field label="Asset type" required><Select value={draft.type} onChange={(v) => setDraft({ ...draft, type: v as AssetType })} options={[...ASSET_TYPES]} /></Field>
              <Field label="Status"><Select value={draft.status} onChange={(v) => setDraft({ ...draft, status: v as AssetRecord["status"] })} options={[...ASSET_STATUSES]} /></Field>
              <Field label="District" required error={errors.district}><Select value={draft.district} onChange={(v) => setDraft({ ...draft, district: v, block: "" })} options={HARYANA_DISTRICTS.map((d) => d.name)} placeholder="Select district" /></Field>
              <Field label="Block">
                {HARYANA_BLOCKS[draft.district] ? <Select value={draft.block} onChange={(v) => setDraft({ ...draft, block: v })} options={HARYANA_BLOCKS[draft.district]} placeholder="Select block" /> : <input className="input" value={draft.block} onChange={(e) => setDraft({ ...draft, block: e.target.value })} />}
              </Field>
              <Field label="Owner / operator"><Select value={draft.owner} onChange={(v) => setDraft({ ...draft, owner: v })} options={ASSET_OWNERS} /></Field>
              <Field label="Capacity (MT)" error={errors.capacity_mt} hint="Per day for pack houses and centres, total for storage. 1 MT = 10 Qtl."><input className="input" type="number" step="0.01" value={draft.capacity_mt} onChange={(e) => setDraft({ ...draft, capacity_mt: e.target.value })} /></Field>
              <Field label="Current utilisation (%)" error={errors.utilisation_pct}><input className="input" type="number" value={draft.utilisation_pct} onChange={(e) => setDraft({ ...draft, utilisation_pct: e.target.value })} /></Field>
              <Field label="Investment (Rs lakh)" error={errors.investment_inr_lakh}><input className="input" type="number" step="0.01" value={draft.investment_inr_lakh} onChange={(e) => setDraft({ ...draft, investment_inr_lakh: e.target.value })} /></Field>
              <Field label="Commissioned (year)" error={errors.commissioned_year}><input className="input" type="number" value={draft.commissioned_year} onChange={(e) => setDraft({ ...draft, commissioned_year: e.target.value })} /></Field>
              <Field label="Condition"><Select value={draft.condition ?? ""} onChange={(v) => setDraft({ ...draft, condition: v })} options={CONDITIONS} /></Field>
              <Field label="Last inspection"><input className="input" type="date" value={draft.last_inspection} onChange={(e) => setDraft({ ...draft, last_inspection: e.target.value })} /></Field>
              <Field label="Manager / contact role"><input className="input" value={draft.manager} onChange={(e) => setDraft({ ...draft, manager: e.target.value })} /></Field>
              <Field label="Power backup"><Select value={draft.power_backup ?? ""} onChange={(v) => setDraft({ ...draft, power_backup: v })} options={["Yes", "No"]} /></Field>
              <Field label="Funding scheme"><input className="input" placeholder="e.g. MIDH, AIF, HSHM" value={draft.scheme} onChange={(e) => setDraft({ ...draft, scheme: e.target.value })} /></Field>
            </FormGrid>
            <Field label="Linked Producer Groups"><MultiChip options={producerGroups.map((p) => p.pg_id)} value={draft.linked_pg_ids} onChange={(v) => setDraft({ ...draft, linked_pg_ids: v })} /></Field>
            <Field label="Location" required error={errors.location}><PointCapture value={draft.location} center={center} onChange={(p) => setDraft({ ...draft, location: p })} /></Field>
            <div className="flex flex-wrap items-center gap-3">
              <label className="btn-ghost text-xs cursor-pointer">
                <Camera size={13} /> {draft.photo ? "Replace photo" : "Add photo"}
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => { const file = e.target.files?.[0]; if (file) setDraft({ ...draft, photo: await compressImage(file) }); }} />
              </label>
              {draft.photo && <img src={draft.photo} alt="Asset" className="h-20 rounded-lg border border-border" />}
            </div>
            <div className="flex gap-2">
              <button className="btn-primary" onClick={save}>Save asset</button>
              <button className="btn-ghost" onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3 mb-4">
        <StatCard label="Assets" value={String(infra.length)} sub={`${filtered.length - infra.length} mandis`} />
        <StatCard label="Operational" value={String(operational.length)} tone="good" />
        <StatCard label="Under construction / planned" value={String(infra.filter(({ a }) => a.status === "Under construction" || a.status === "Planned").length)} tone="warn" />
        <StatCard label="Handling capacity" value={`${handlingMtDay.toLocaleString("en-IN")} MT/day`} />
        <StatCard label="Cold storage capacity" value={`${storageMt.toLocaleString("en-IN")} MT`} />
        <StatCard label="Avg. utilisation" value={utils.length ? `${Math.round(utils.reduce((a, b) => a + b, 0) / utils.length)}%` : "-"} sub={`${throughput.toLocaleString("en-IN")} MT/month`} />
        <StatCard label="Investment" value={formatINR(investment * 100000)} />
        <StatCard label="PGs served" value={`${pgsServed} of ${producerGroups.length}`} sub={repair ? `${repair} asset(s) need repair` : undefined} tone={repair ? "warn" : "neutral"} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        <ChartCard title="Assets by type" rows={byType as unknown as Record<string, unknown>[]} filename="assets-by-type"><ResponsiveContainer width="100%" height={200}>
            <BarChart data={byType} layout="vertical" margin={{ left: 10 }}>
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
              <YAxis type="category" dataKey="type" width={110} tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Bar isAnimationActive={false} dataKey="n" radius={[0, 4, 4, 0]}>{byType.map((b) => <Cell key={b.type} fill={b.fill} />)}</Bar>
            </BarChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Status" rows={byStatus as unknown as Record<string, unknown>[]} filename="status"><ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie data={byStatus} dataKey="value" nameKey="name" innerRadius={40} outerRadius={70} isAnimationActive={false}>
                {byStatus.map((s, i) => <Cell key={s.name} fill={["#16A34A", "#F5A623", "#6B6478", "#DC2626"][i % 4]} />)}
              </Pie>
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Capacity by district" subtitle="Handling MT/day; storage in tens of MT" rows={byDistrict as unknown as Record<string, unknown>[]} filename="capacity-by-district"><ResponsiveContainer width="100%" height={200}>
            <BarChart data={byDistrict}>
              <XAxis dataKey="district" tick={{ fontSize: 9 }} interval={0} angle={-30} textAnchor="end" height={45} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Bar isAnimationActive={false} dataKey="handling" name="Handling MT/day" fill="#4E2A84" />
              <Bar isAnimationActive={false} dataKey="storage" name="Storage (x10 MT)" fill="#2563EB" />
            </BarChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Utilisation bands" subtitle="Operational assets" rows={bands as unknown as Record<string, unknown>[]} filename="utilisation-bands"><ResponsiveContainer width="100%" height={200}>
            <BarChart data={bands}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="band" tick={{ fontSize: 9 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Bar isAnimationActive={false} dataKey="n" radius={[4, 4, 0, 0]}>{bands.map((b, i) => <Cell key={b.band} fill={["#6B6478", "#DC2626", "#F5A623", "#16A34A"][i]} />)}</Bar>
            </BarChart>
          </ResponsiveContainer></ChartCard>
      </div>

      <Card className="mb-4">
        <SectionHeader title="Asset map" subtitle="Colour shows asset type; faded markers are not yet operational. Click a marker for details." />
        <BaseMap height={420} fitPoints={filtered.map(({ a }) => a)} legendTitle="Asset types" legend={ASSET_TYPES.map((ty) => ({ label: ty, color: ASSET_COLORS[ty] }))}>
          {filtered.length > 0 && <FitBounds points={filtered.map(({ a }) => a)} maxZoom={12} />}
          {filtered.map(({ a, d }) => (
            <CircleMarker key={a.asset_id} center={toTuple(a)} radius={a.type === "APMC Mandi" ? 5 : 6 + Math.min(8, (Number(a.capacity_mt) || 0) / 10)} eventHandlers={{ click: () => setSelected(a.asset_id) }} pathOptions={{ color: ASSET_COLORS[a.type], fillColor: ASSET_COLORS[a.type], fillOpacity: a.status === "Operational" ? 0.8 : 0.25, weight: 2 }}>
              <Popup><div className="text-sm"><b>{a.name}</b><br />{a.type} · {a.status}<br />{a.district}{a.capacity_mt ? ` · ${a.capacity_mt} MT` : ""}{d.utilisation_pct ? ` · ${d.utilisation_pct}% used` : ""}</div></Popup>
            </CircleMarker>
          ))}
        </BaseMap>
        <div className="flex flex-wrap gap-3 mt-3 text-xs">
          {ASSET_TYPES.map((ty) => <span key={ty} className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full" style={{ background: ASSET_COLORS[ty] }} /> {ty}</span>)}
        </div>
      </Card>

      {sel && (
        <Card className="mb-4">
          <SectionHeader title={sel.a.name} subtitle={`${sel.a.type} · ${sel.a.district}${sel.a.block ? `, ${sel.a.block}` : ""}`} right={<button className="text-muted hover:text-ink" onClick={() => setSelected(null)}><X size={16} /></button>} />
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3 text-sm">
            {[
              ["Status", sel.a.status],
              ["Owner", sel.a.owner],
              ["Capacity", sel.a.capacity_mt ? `${sel.a.capacity_mt} MT` : "-"],
              ["Utilisation", sel.d.utilisation_pct ? `${sel.d.utilisation_pct}%` : "-"],
              ["Throughput", sel.d.throughput_mt_month ? `${sel.d.throughput_mt_month} MT/month` : "-"],
              ["Investment", sel.d.investment_inr_lakh ? `Rs ${sel.d.investment_inr_lakh} lakh` : "-"],
              ["Condition", sel.d.condition],
              ["Last inspection", sel.d.last_inspection],
              ["Power backup", sel.d.power_backup],
              ["Temperature", sel.d.temperature],
              ["Operating season", sel.d.operating_season],
              ["Manager", sel.d.manager],
              ["Commissioned", sel.a.commissioned_year || "-"],
              ["Scheme", sel.a.scheme || "-"],
              ["Linked PGs", sel.a.linked_pg_ids.map((id) => pgById(id)?.name).join(", ") || "-"],
              ["Coordinates", `${sel.a.lat.toFixed(4)}, ${sel.a.lng.toFixed(4)}${sel.a.location_simulated ? " (approx.)" : ""}`],
            ].map(([k, v]) => <div key={k}><div className="subtle text-[11px]">{t(k)}</div><div className="font-medium text-ink">{v}</div></div>)}
          </div>
          {sel.d.illustrative && <p className="subtle text-xs mt-3">Utilisation, investment, condition and inspection values for seeded assets are illustrative.</p>}
          {sel.a.photo && <img src={sel.a.photo} alt="Asset" className="mt-3 max-h-48 rounded-lg border border-border" />}
        </Card>
      )}

      <Card>
        <SectionHeader title="Asset list" subtitle={`${filtered.length} asset(s). Click a row for full details.`} />
        {filtered.length === 0 ? (
          <EmptyState icon={<Warehouse size={20} />} title="No assets match" body="Change the filters or add an asset." />
        ) : (
          <>
          <Table>
            <thead><tr><Th>Asset</Th><Th>Type</Th><Th>District</Th><Th>Owner</Th><Th>Capacity (MT)</Th><Th>Utilisation</Th><Th>Condition</Th><Th>Linked PGs</Th><Th>Status</Th>{canEdit && <Th>Actions</Th>}</tr></thead>
            <tbody>
              {paged.rows.map(({ a, d }) => (
                <tr key={a.asset_id} className={`cursor-pointer hover:bg-gt-purple/5 ${selected === a.asset_id ? "bg-gt-purple/5" : ""}`} onClick={() => setSelected(a.asset_id)}>
                  <Td className="font-medium">{a.name}<div className="subtle text-[11px]">{a.source === "captured" ? "Captured" : "Seeded"}{a.location_simulated ? ", approximate location" : ""}</div></Td>
                  <Td className="text-xs">{a.type}</Td>
                  <Td className="text-xs">{a.district}{a.block ? `, ${a.block}` : ""}</Td>
                  <Td className="text-xs">{a.owner}</Td>
                  <Td>{a.capacity_mt || "-"}</Td>
                  <Td>
                    {d.utilisation_pct ? (
                      <div className="flex items-center gap-2 w-24">
                        <div className="flex-1 h-1.5 rounded-full bg-surface overflow-hidden"><div className={`h-full ${d.utilisation_pct >= 80 ? "bg-good" : d.utilisation_pct >= 60 ? "bg-warn" : "bg-bad"}`} style={{ width: `${d.utilisation_pct}%` }} /></div>
                        <span className="text-xs">{d.utilisation_pct}%</span>
                      </div>
                    ) : "-"}
                  </Td>
                  <Td>{d.condition === "-" ? "-" : <Badge tone={d.condition === "Good" ? "good" : d.condition === "Fair" ? "warn" : "bad"}>{d.condition}</Badge>}</Td>
                  <Td className="text-xs">{a.linked_pg_ids.length || "-"}</Td>
                  <Td><Badge tone={a.status === "Operational" ? "good" : a.status === "Non-functional" ? "bad" : "warn"}>{a.status}</Badge></Td>
                  {canEdit && (
                    <Td>
                      {a.source === "captured" ? (
                        <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                          <button className="text-muted hover:text-gt-purple" onClick={() => open(a)}><Pencil size={14} /></button>
                          <button className="text-muted hover:text-bad" onClick={() => { if (window.confirm(`Delete ${a.name}?`)) deleteAsset(a.asset_id); }}><Trash2 size={14} /></button>
                        </div>
                      ) : <span className="subtle text-[11px]">Seeded</span>}
                    </Td>
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
          <Pager {...paged} />
          </>
        )}
      </Card>
    </div>
  );
}
