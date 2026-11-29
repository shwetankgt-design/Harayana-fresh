import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Circle, CircleMarker, Polygon, Polyline, Popup, Tooltip as MapTooltip } from "react-leaflet";
import { Map as MapIcon, Lightbulb, Target } from "lucide-react";
import { Badge, Card, IllustrativeTag, PageHeader, SectionHeader, StatCard, Table, Td, Th } from "../components/ui";
import { BaseMap, FitBounds, toTuple } from "../components/map/MapKit";
import { cropPlans, producerGroups, pgById } from "../data/seed";
import { ASSET_STATUSES, ASSET_TYPES, HARYANA_DISTRICTS, HF_CROPS, PG_LOCATIONS, type AssetType, type LatLng } from "../data/haryanaMaster";
import { useRegistry } from "../lib/registryStore";
import { registryRows } from "../lib/farmerRegistry";
import { haversineMeters } from "../lib/geo";
import { ASSET_COLORS, useAllAssets } from "./AssetRegistryModule";
import { useLang } from "../lib/i18n";
import { downloadCsv } from "../components/charts";
import { Download } from "lucide-react";

type Layer = "farmers" | "plots" | "pgs" | "links" | "catchment" | "bubbles" | AssetType;
type Metric = "farmers" | "production" | "capacity" | "underserved";

const BASE_LAYERS: { key: Layer; label: string; color: string }[] = [
  { key: "farmers", label: "Farmers", color: "#F5A623" },
  { key: "plots", label: "Land plots", color: "#EAB308" },
  { key: "pgs", label: "Producer Groups", color: "#0F766E" },
  { key: "links", label: "PG to farmer links", color: "#94A3B8" },
  { key: "catchment", label: "Catchment rings", color: "#7B5AA6" },
  { key: "bubbles", label: "District bubbles", color: "#EC6B24" },
];
const HUB_TYPES: AssetType[] = ["Collection Centre (Spoke)", "Integrated Pack House (Hub)"];
// A season's handling capacity: MT/day x 10 Qtl/MT x 120 operating days.
const SEASON_QTL_PER_MT_DAY = 10 * 120;

// One strategic map for PMU and administration: who is served by the value-chain network,
// where the gaps are, and where the next collection centre would help most.
export default function GeoSingleViewModule() {
  const { t } = useLang();
  const registry = useRegistry();
  const assets = useAllAssets();
  const [f, setF] = useState({ district: "", pg: "", crop: "", assetStatus: "", source: "all", radiusKm: 15, metric: "farmers" as Metric });
  const [layers, setLayers] = useState<Set<Layer>>(new Set<Layer>(["farmers", "pgs", "catchment", ...HUB_TYPES, "Cold Storage", "Fulfilment Centre"]));
  const toggle = (l: Layer) => setLayers((s) => { const n = new Set(s); if (n.has(l)) n.delete(l); else n.add(l); return n; });
  const on = (l: Layer) => layers.has(l);

  const allFarmers = useMemo(() => registryRows(registry.surveys).filter((r) => r.status !== "Draft"), [registry.surveys]);
  const hubs = assets.filter((a) => HUB_TYPES.includes(a.type) && a.status === "Operational");
  const mandis = assets.filter((a) => a.type === "APMC Mandi");

  // Distance from every farmer to the nearest operational hub and mandi.
  const reach = useMemo(() => {
    const m = new Map<string, { hubKm: number; hub: string; mandiKm: number }>();
    allFarmers.forEach((r) => {
      if (!r.home) return;
      let hubKm = Infinity, hub = "", mandiKm = Infinity;
      hubs.forEach((h) => { const d = haversineMeters(r.home!, h) / 1000; if (d < hubKm) { hubKm = d; hub = h.name; } });
      mandis.forEach((x) => { mandiKm = Math.min(mandiKm, haversineMeters(r.home!, x) / 1000); });
      m.set(r.key, { hubKm, hub, mandiKm });
    });
    return m;
  }, [allFarmers, hubs, mandis]);

  const farmers = allFarmers.filter((r) =>
    (!f.district || r.district === f.district) && (!f.pg || r.pg_id === f.pg) && (!f.crop || r.crops.includes(f.crop)) &&
    (f.source === "all" || (f.source === "gps" ? !!r.survey : !r.survey))
  );
  const fPgs = producerGroups.filter((p) => (!f.district || p.district === f.district) && (!f.pg || p.pg_id === f.pg) && (!f.crop || p.primary_crops.includes(f.crop as never)));
  const fAssets = assets.filter((a) => (!f.district || a.district === f.district) && (!f.pg || a.linked_pg_ids.includes(f.pg) || a.type === "APMC Mandi") && (!f.assetStatus || a.status === f.assetStatus));
  const plots = farmers.flatMap((r) => r.plots.filter((p) => p.boundary.length >= 3 && (!f.crop || p.crop === f.crop)).map((p) => ({ row: r, plot: p })));

  const mapped = farmers.filter((r) => reach.has(r.key));
  const underserved = mapped.filter((r) => reach.get(r.key)!.hubKm > f.radiusKm);
  const avgHub = mapped.length ? mapped.reduce((s, r) => s + reach.get(r.key)!.hubKm, 0) / mapped.length : 0;
  const avgMandi = mapped.length ? mapped.reduce((s, r) => s + reach.get(r.key)!.mandiKm, 0) / mapped.length : 0;

  // Where a new collection centre would serve the most currently unserved farmers: the village
  // with the most underserved farmers, placed at their average location.
  const gapVillages = Object.values(
    underserved.reduce<Record<string, { village: string; district: string; n: number; lat: number; lng: number }>>((m, r) => {
      const k = `${r.district}|${r.village}`;
      m[k] ??= { village: r.village, district: r.district, n: 0, lat: 0, lng: 0 };
      m[k].n++;
      m[k].lat += r.home!.lat;
      m[k].lng += r.home!.lng;
      return m;
    }, {})
  ).map((v) => ({ ...v, lat: v.lat / v.n, lng: v.lng / v.n })).sort((a, b) => b.n - a.n);
  const suggestion = gapVillages[0];

  const districtStats = HARYANA_DISTRICTS.map((d) => {
    const fs = allFarmers.filter((r) => r.district === d.name);
    const production = cropPlans.filter((p) => fs.some((r) => r.farmer_id === p.farmer_id)).reduce((s, p) => s + p.expected_yield_qtl, 0);
    const handling = assets.filter((a) => a.district === d.name && a.status === "Operational" && a.type !== "Cold Storage" && a.type !== "APMC Mandi").reduce((s, a) => s + (Number(a.capacity_mt) || 0), 0);
    const seasonCapacity = handling * SEASON_QTL_PER_MT_DAY;
    const under = fs.filter((r) => reach.has(r.key) && reach.get(r.key)!.hubKm > f.radiusKm).length;
    return { ...d, farmers: fs.length, production: Math.round(production), handling, seasonCapacity, cover: production ? Math.round((seasonCapacity / production) * 100) : 0, under, mandis: mandis.filter((m) => m.district === d.name).length };
  }).filter((d) => d.farmers || d.handling || d.mandis);

  const metricValue = (d: (typeof districtStats)[number]) => (f.metric === "farmers" ? d.farmers : f.metric === "production" ? d.production : f.metric === "capacity" ? d.handling : d.under);
  const maxMetric = Math.max(1, ...districtStats.map(metricValue));

  const focus: LatLng[] = [
    ...farmers.flatMap((r) => (r.home ? [r.home] : [])),
    ...fPgs.map((p) => PG_LOCATIONS[p.pg_id]),
    ...(f.district || f.pg ? fAssets.filter((a) => a.type !== "APMC Mandi") : []),
  ];

  return (
    <div>
      <PageHeader title="Geo Single View" subtitle="Farmers, land plots, Producer Groups and value-chain assets on one map, with coverage gaps and where to invest next" icon={<MapIcon size={20} />} />

      <Card className="mb-4">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
          <select className="input" value={f.district} onChange={(e) => setF({ ...f, district: e.target.value, pg: "" })}><option value="">{t("All districts")}</option>{HARYANA_DISTRICTS.map((d) => <option key={d.name}>{d.name}</option>)}</select>
          <select className="input" value={f.pg} onChange={(e) => setF({ ...f, pg: e.target.value })}><option value="">{t("All Producer Groups")}</option>{producerGroups.filter((p) => !f.district || p.district === f.district).map((p) => <option key={p.pg_id} value={p.pg_id}>{p.name}</option>)}</select>
          <select className="input" value={f.crop} onChange={(e) => setF({ ...f, crop: e.target.value })}><option value="">{t("All crops")}</option>{HF_CROPS.map((c) => <option key={c.name}>{c.name}</option>)}</select>
          <select className="input" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}><option value="all">{t("All farmers")}</option><option value="gps">{t("GPS captured only")}</option><option value="seeded">{t("Seeded only")}</option></select>
          <select className="input" value={f.assetStatus} onChange={(e) => setF({ ...f, assetStatus: e.target.value })}><option value="">{t("All asset statuses")}</option>{ASSET_STATUSES.map((s) => <option key={s} value={s}>{t(s)}</option>)}</select>
          <select className="input" value={f.radiusKm} onChange={(e) => setF({ ...f, radiusKm: Number(e.target.value) })}>{[10, 15, 20, 25].map((r) => <option key={r} value={r}>{t("Service radius")} {r} km</option>)}</select>
          <select className="input" value={f.metric} onChange={(e) => setF({ ...f, metric: e.target.value as Metric })}>
            <option value="farmers">{t("Bubbles: farmers")}</option>
            <option value="production">{t("Bubbles: expected production")}</option>
            <option value="capacity">{t("Bubbles: handling capacity")}</option>
            <option value="underserved">{t("Bubbles: underserved farmers")}</option>
          </select>
        </div>
        <div className="mt-2"><IllustrativeTag label="Seeded locations simulated" /></div>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3 mb-4">
        <StatCard label="Farmers on map" value={String(mapped.length)} sub={`${farmers.filter((r) => r.survey && r.home).length} GPS captured`} />
        <StatCard label="Mapped plots" value={String(plots.length)} sub={`${plots.reduce((s, x) => s + (x.plot.mapped_acres ?? 0), 0).toFixed(0)} acres`} />
        <StatCard label="Producer Groups" value={String(fPgs.length)} />
        <StatCard label="Value-chain assets" value={String(fAssets.filter((a) => a.type !== "APMC Mandi").length)} />
        <StatCard label="Within service radius" value={mapped.length ? `${Math.round(((mapped.length - underserved.length) / mapped.length) * 100)}%` : "-"} sub={`${f.radiusKm} km of a centre or pack house`} tone="good" />
        <StatCard label="Underserved farmers" value={String(underserved.length)} tone={underserved.length ? "bad" : "good"} />
        <StatCard label="Avg. distance to centre" value={`${avgHub.toFixed(1)} km`} />
        <StatCard label="Avg. distance to mandi" value={`${avgMandi.toFixed(1)} km`} />
      </div>

      <Card className="mb-4">
        <div className="flex flex-wrap gap-1.5 mb-3">
          {[...BASE_LAYERS, ...ASSET_TYPES.map((ty) => ({ key: ty as Layer, label: ty, color: ASSET_COLORS[ty] }))].map((l) => (
            <button key={l.key} type="button" onClick={() => toggle(l.key)} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium border ${on(l.key) ? "bg-white border-ink/30 text-ink" : "bg-surface border-border text-muted line-through"}`}>
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: l.color }} /> {t(l.label)}
            </button>
          ))}
        </div>
        <BaseMap
          height={600}
          fitPoints={focus}
          legendTitle="Map key"
          legend={[
            { label: "Farmer (GPS captured)", color: "#B45309" },
            { label: "Farmer (simulated location)", color: "#F5A623" },
            { label: `Farmer beyond ${f.radiusKm} km of a centre`, color: "#DC2626" },
            { label: "Producer Group", color: "#14B8A6" },
            { label: "Catchment ring", color: "#7B5AA6", shape: "ring" },
            { label: "Suggested new centre", color: "#DC2626", shape: "ring" },
            ...ASSET_TYPES.map((ty) => ({ label: ty, color: ASSET_COLORS[ty] })),
          ]}
        >
          {focus.length > 0 && <FitBounds points={focus} maxZoom={f.district || f.pg ? 11 : 8} />}

          {on("bubbles") && districtStats.map((d) => metricValue(d) > 0 && (
            <Circle key={`b-${d.name}`} center={toTuple(d)} radius={4000 + (metricValue(d) / maxMetric) * 22000} pathOptions={{ color: "#EC6B24", fillColor: "#EC6B24", fillOpacity: 0.15, weight: 1 }}>
              <MapTooltip>{d.name}: {metricValue(d).toLocaleString("en-IN")}</MapTooltip>
            </Circle>
          ))}

          {on("catchment") && fAssets.filter((a) => HUB_TYPES.includes(a.type) && a.status === "Operational").map((a) => (
            <Circle key={`c-${a.asset_id}`} center={toTuple(a)} radius={f.radiusKm * 1000} pathOptions={{ color: ASSET_COLORS[a.type], fillOpacity: 0.04, weight: 1, dashArray: "4 4" }} />
          ))}

          {on("links") && farmers.map((r) => r.home && r.pg_id && PG_LOCATIONS[r.pg_id] && (
            <Polyline key={`l-${r.key}`} positions={[toTuple(r.home), toTuple(PG_LOCATIONS[r.pg_id])]} pathOptions={{ color: "#94A3B8", weight: 1, opacity: 0.6 }} />
          ))}

          {on("plots") && plots.map(({ row, plot }, i) => (
            <Polygon key={`p-${row.key}-${i}`} positions={plot.boundary.map(toTuple)} pathOptions={{ color: "#EAB308", weight: 1.5, fillOpacity: 0.35 }}>
              <Popup><div className="text-sm"><b>{row.name}</b><br />{plot.label}{plot.crop ? ` · ${plot.crop}` : ""}<br />Mapped {plot.mapped_acres} acres{plot.simulated ? " (simulated)" : ""}</div></Popup>
            </Polygon>
          ))}

          {fAssets.filter((a) => on(a.type)).map((a) => (
            <CircleMarker key={a.asset_id} center={toTuple(a)} radius={a.type === "APMC Mandi" ? 5 : 8} pathOptions={{ color: ASSET_COLORS[a.type], fillColor: ASSET_COLORS[a.type], fillOpacity: a.status === "Operational" ? 0.85 : 0.3, weight: 2 }}>
              <Popup><div className="text-sm"><b>{a.name}</b><br />{a.type} · {a.status}<br />{a.district}{a.capacity_mt ? ` · ${a.capacity_mt} MT` : ""}{a.linked_pg_ids.length ? <><br />Serves: {a.linked_pg_ids.map((id) => pgById(id)?.name).join(", ")}</> : null}</div></Popup>
            </CircleMarker>
          ))}

          {on("farmers") && farmers.map((r) => {
            if (!r.home) return null;
            const rc = reach.get(r.key);
            const far = rc && rc.hubKm > f.radiusKm;
            return (
              <CircleMarker key={`f-${r.key}`} center={toTuple(r.home)} radius={r.survey ? 6 : 3.5} pathOptions={{ color: far ? "#DC2626" : r.survey ? "#B45309" : "#F5A623", fillColor: far ? "#DC2626" : "#F5A623", fillOpacity: r.survey ? 0.95 : 0.65, weight: r.survey ? 2 : 1 }}>
                <Popup>
                  <div className="text-sm">
                    <b>{r.name}</b> ({r.farmer_id})<br />{r.village}, {r.district}<br />{pgById(r.pg_id)?.name ?? "No PG"}<br />{r.crops.join(", ")}<br />
                    {rc && <>Nearest centre: {rc.hub} ({rc.hubKm.toFixed(1)} km)<br />Nearest mandi: {rc.mandiKm.toFixed(1)} km<br /></>}
                    <span className="text-xs">{r.home_simulated ? "Simulated location" : "GPS captured"}</span><br />
                    <Link to={`/farmer-registry/${r.key}`} className="text-gt-purple underline text-xs">Open farmer record</Link>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}

          {on("pgs") && fPgs.map((p) => (
            <CircleMarker key={p.pg_id} center={toTuple(PG_LOCATIONS[p.pg_id])} radius={11} pathOptions={{ color: "#0F766E", fillColor: "#14B8A6", fillOpacity: 0.9, weight: 3 }}>
              <Popup><div className="text-sm"><b>{p.name}</b><br />{p.district} · {p.member_count} members · {p.total_land_acres} acres<br />Crops: {p.primary_crops.join(", ")}</div></Popup>
            </CircleMarker>
          ))}

          {suggestion && (
            <CircleMarker center={toTuple(suggestion)} radius={13} pathOptions={{ color: "#DC2626", fillColor: "#fff", fillOpacity: 1, weight: 3, dashArray: "3 3" }}>
              <MapTooltip permanent direction="right" offset={[10, 0]}>{t("Suggested new centre")}: {suggestion.village}</MapTooltip>
            </CircleMarker>
          )}
        </BaseMap>
        <p className="subtle text-xs mt-2">Red dots are farmers more than {f.radiusKm} km from an operational collection centre or pack house. Large dots have captured GPS; small dots are seeded farmers placed near their village.</p>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <Card>
          <SectionHeader title="Strategic insights" right={<Lightbulb size={16} className="text-gt-orange" />} />
          <ul className="space-y-2 text-sm text-ink">
            <li>{mapped.length ? Math.round(((mapped.length - underserved.length) / mapped.length) * 100) : 0}% of mapped farmers are within {f.radiusKm} km of an operational collection centre or pack house.</li>
            <li>{underserved.length} farmer(s) are outside that radius{gapVillages.length ? `, most in ${gapVillages.slice(0, 3).map((v) => `${v.village} (${v.n})`).join(", ")}` : ""}.</li>
            {suggestion && <li className="flex gap-2"><Target size={14} className="text-bad shrink-0 mt-0.5" /> A new collection centre near {suggestion.village}, {suggestion.district} would bring {suggestion.n} more farmer(s) within reach.</li>}
            {districtStats.filter((d) => d.production && d.cover < 100).slice(0, 3).map((d) => (
              <li key={d.name}>{d.name}: handling capacity covers about {d.cover}% of expected production in a 120-day season.</li>
            ))}
            <li>Average distance to the nearest mandi is {avgMandi.toFixed(1)} km.</li>
          </ul>
          <p className="subtle text-xs mt-3">Distances are straight-line. Seeded farmer locations are simulated, so treat these as indicative.</p>
        </Card>
        <Card className="lg:col-span-2">
          <SectionHeader title="District supply and infrastructure" subtitle="Expected production against season handling capacity (MT/day x 10 x 120 days). Click a row to focus the map." right={<button className="no-print btn-ghost !py-1 text-xs" onClick={() => downloadCsv("district-supply-infrastructure", districtStats.map((d) => ({ District: d.name, Farmers: d.farmers, "Expected production Qtl": d.production, "Handling MT/day": d.handling, "Capacity cover %": d.cover, "Underserved farmers": d.under, Mandis: d.mandis })))}><Download size={12} /> CSV</button>} />
          <Table>
            <thead><tr><Th>District</Th><Th>Farmers</Th><Th>Expected production (Qtl)</Th><Th>Handling (MT/day)</Th><Th>Capacity cover</Th><Th>Underserved</Th><Th>Mandis</Th></tr></thead>
            <tbody>
              {districtStats.map((d) => (
                <tr key={d.name} className="cursor-pointer hover:bg-gt-purple/5" onClick={() => { setF({ ...f, district: d.name, pg: "" }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                  <Td className="font-medium">{d.name}</Td>
                  <Td>{d.farmers}</Td>
                  <Td>{d.production.toLocaleString("en-IN")}</Td>
                  <Td>{d.handling}</Td>
                  <Td>{d.production ? <Badge tone={d.cover >= 100 ? "good" : d.cover >= 50 ? "warn" : "bad"}>{d.cover}%</Badge> : "-"}</Td>
                  <Td>{d.under ? <Badge tone="bad">{d.under}</Badge> : "0"}</Td>
                  <Td>{d.mandis}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>

      {gapVillages.length > 0 && (
        <Card>
          <SectionHeader title="Coverage gaps by village" subtitle={`Farmers more than ${f.radiusKm} km from an operational centre or pack house`} right={<button className="no-print btn-ghost !py-1 text-xs" onClick={() => downloadCsv("coverage-gaps-by-village", gapVillages.map((v) => ({ Village: v.village, District: v.district, "Underserved farmers": v.n, Latitude: v.lat.toFixed(5), Longitude: v.lng.toFixed(5) })))}><Download size={12} /> CSV</button>} />
          <Table>
            <thead><tr><Th>Village</Th><Th>District</Th><Th>Underserved farmers</Th></tr></thead>
            <tbody>{gapVillages.slice(0, 10).map((v) => <tr key={`${v.district}-${v.village}`}><Td className="font-medium">{v.village}</Td><Td>{v.district}</Td><Td>{v.n}</Td></tr>)}</tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}
