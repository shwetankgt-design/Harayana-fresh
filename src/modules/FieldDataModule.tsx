import { useMemo, useState } from "react";
import { ComposedChart, Line, Bar, BarChart, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend, ReferenceLine } from "recharts";
import { Satellite, Droplets, Thermometer, CloudRain, Wind, Sprout, Bug, Battery, Search } from "lucide-react";
import { Badge, Card, EmptyState, PageHeader, SectionHeader, SimulatedTag, StatCard, Table, Td, Th } from "../components/ui";
import { useRole } from "../lib/role";
import { DISTRICTS, farmerById } from "../data/seed";
import { avg, allFieldProfiles, profilesForFarmer, type FieldProfile, type Level } from "../lib/fieldSim";
import { formatDateTime } from "../lib/format";
import { useLang } from "../lib/i18n";
import { ChartCard, ChartTooltip, CsvButton } from "../components/charts";

const LEVEL_TONE: Record<Level, "good" | "warn" | "bad"> = { Low: "good", Medium: "warn", High: "bad" };
const NUTRIENT_TONE: Record<Level, "bad" | "warn" | "good"> = { Low: "bad", Medium: "warn", High: "good" };
const URGENCY_TONE = { Now: "bad", "1-2 days": "warn", "3-4 days": "neutral", "Not needed": "good" } as const;

function flagTone(flag: string): "good" | "warn" | "bad" | "neutral" {
  if (flag === "Normal") return "good";
  if (flag === "Excess Rainfall" || flag === "High pest risk" || flag === "Sensor offline") return "bad";
  return "warn";
}

const ago = (min: number) => (min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");

function Mini({ icon: Icon, label, value }: { icon: typeof Droplets; label: string; value: string }) {
  const { t } = useLang();
  return (
    <div className="rounded-lg bg-surface px-3 py-2">
      <div className="subtle text-[11px] flex items-center gap-1"><Icon size={12} /> {t(label)}</div>
      <div className="text-sm font-bold text-ink mt-0.5">{value}</div>
    </div>
  );
}

function Bar2({ label, value, max, level }: { label: string; value: string; max: number; level: Level }) {
  const n = parseFloat(value);
  return (
    <div>
      <div className="flex justify-between text-[11px] text-muted"><span>{label}</span><span className="font-semibold text-ink">{value}</span></div>
      <div className="h-1.5 rounded-full bg-surface overflow-hidden mt-0.5"><div className={`h-full ${NUTRIENT_TONE[level] === "bad" ? "bg-bad" : NUTRIENT_TONE[level] === "warn" ? "bg-warn" : "bg-good"}`} style={{ width: `${Math.min(100, (n / max) * 100)}%` }} /></div>
    </div>
  );
}

function ParcelCard({ p }: { p: FieldProfile }) {
  const { t } = useLang();
  const r = p.reading;
  const farmer = farmerById(p.parcel.farmer_id);
  return (
    <Card>
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div>
          <div className="font-semibold text-ink">{p.parcel.village} · {p.parcel.parcel_id}</div>
          <div className="subtle text-xs">{p.parcel.area_acres} acres · {p.parcel.soil_type} · {p.parcel.irrigation_source}{farmer ? ` · ${farmer.name}` : ""}</div>
          <div className="subtle text-xs">{p.crop ? `${t(p.crop)}: ${p.stage}${p.daysAfterSowing !== null && p.daysAfterSowing >= 0 ? `, day ${p.daysAfterSowing}` : ""}` : p.stage} · {formatDateTime(r.recorded_at)}</div>
        </div>
        <div className="flex gap-1.5 flex-wrap justify-end">
          {p.flags.length === 0 ? <Badge tone="good">Normal</Badge> : p.flags.map((f) => <Badge key={f} tone={flagTone(f)}>{f}</Badge>)}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
        <Mini icon={Droplets} label="Soil moisture" value={`${r.soil_moisture_pct}%`} />
        <Mini icon={Thermometer} label="Soil temperature" value={`${r.soil_temperature_c} °C`} />
        <Mini icon={Thermometer} label="Air temperature" value={`${r.ambient_temperature_c} °C`} />
        <Mini icon={CloudRain} label="Rain (24 h)" value={`${r.rainfall_mm_24h} mm`} />
        <Mini icon={Wind} label="Wind" value={`${p.wind} km/h`} />
        <Mini icon={Sprout} label="Crop greenness (NDVI)" value={p.ndvi.toFixed(2)} />
      </div>

      <div className="mb-3">
        <div className="text-xs font-semibold text-ink mb-1">{t("Soil moisture and rain, last 30 days")}</div>
        <ResponsiveContainer width="100%" height={150}>
          <ComposedChart data={p.series}>
            <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
            <XAxis dataKey="label" tick={{ fontSize: 9 }} interval={6} />
            <YAxis yAxisId="m" tick={{ fontSize: 9 }} domain={[0, 80]} />
            <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 9 }} />
            <Tooltip content={<ChartTooltip />} />
            <Bar isAnimationActive={false} yAxisId="r" dataKey="rain" name="Rain mm" fill="#93C5FD" />
            <Line isAnimationActive={false} yAxisId="m" type="monotone" dataKey="moisture" name="Moisture %" stroke="#4E2A84" strokeWidth={2} dot={false} />
            <ReferenceLine yAxisId="m" y={p.irrigation.threshold} stroke="#DC2626" strokeDasharray="4 4" />
          </ComposedChart>
        </ResponsiveContainer>
        <div className="text-[10px] text-muted">{t("Red line: moisture below which this crop needs water")}</div>
      </div>

      <div className="rounded-lg border border-border p-3 mb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="text-xs font-semibold text-ink">{t("Irrigation advice")}</div>
          <Badge tone={URGENCY_TONE[p.irrigation.urgency]}>{p.irrigation.urgency === "Not needed" ? "Not needed" : `Irrigate: ${p.irrigation.urgency}`}</Badge>
        </div>
        <p className="text-xs text-muted mt-1">
          {p.irrigation.urgency === "Not needed"
            ? p.forecast.slice(0, 2).some((f) => f.rain >= 10) ? "Rain is forecast within two days, so hold irrigation." : "Soil water is adequate for now."
            : p.irrigation.urgency === "3-4 days" ? "Moisture is close to the limit. Plan an irrigation in 3 to 4 days."
            : `About ${p.irrigation.mm} mm of water is needed to bring moisture back above the crop's limit.`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-3">
        <div>
          <div className="text-xs font-semibold text-ink mb-1.5">{t("Soil health")}</div>
          <div className="space-y-1.5">
            <Bar2 label="Nitrogen (kg/ha)" value={String(p.soil.n)} max={560} level={p.soil.nLevel} />
            <Bar2 label="Phosphorus (kg/ha)" value={String(p.soil.p)} max={40} level={p.soil.pLevel} />
            <Bar2 label="Potassium (kg/ha)" value={String(p.soil.k)} max={380} level={p.soil.kLevel} />
          </div>
          <div className="text-[11px] text-muted mt-1.5">pH {p.soil.ph} · EC {p.soil.ec} dS/m · OC {p.soil.oc}%</div>
        </div>
        <div>
          <div className="text-xs font-semibold text-ink mb-1.5 flex items-center gap-1"><Bug size={12} /> {t("Pest and stress risk")}</div>
          <div className="space-y-1.5 text-[11px]">
            <div className="flex justify-between"><span className="text-muted">{p.pest.name}</span><Badge tone={LEVEL_TONE[p.pest.level]}>{p.pest.level}</Badge></div>
            <div className="flex justify-between"><span className="text-muted">Heat stress</span><span className="font-semibold">{p.heatStress}/100</span></div>
            <div className="flex justify-between"><span className="text-muted">Water stress</span><span className="font-semibold">{p.waterStress}/100</span></div>
            <div className="flex justify-between"><span className="text-muted">Leaf wetness</span><span className="font-semibold">{p.leafWetnessHrs} h</span></div>
          </div>
        </div>
      </div>

      <div className="mb-3">
        <div className="text-xs font-semibold text-ink mb-1.5">{t("5-day forecast")}</div>
        <div className="grid grid-cols-5 gap-1.5 text-center">
          {p.forecast.map((f) => (
            <div key={f.label} className="rounded-lg bg-surface py-1.5">
              <div className="text-[10px] text-muted">{f.label}</div>
              <div className="text-xs font-bold text-ink">{f.tmax}°</div>
              <div className={`text-[10px] ${f.rain ? "text-blue-600 font-semibold" : "text-muted"}`}>{f.rain ? `${f.rain} mm` : "dry"}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3 text-[11px] text-muted">
        <Battery size={12} /> {p.sensor.id} · {p.sensor.status} · {p.sensor.battery}% · signal {p.sensor.signal} · last seen {ago(p.sensor.minutesAgo)}
      </div>
    </Card>
  );
}

export default function FieldDataModule() {
  const { role } = useRole();
  const isOversight = role.id === "pmu" || role.id === "admin";

  if (!isOversight) {
    const profiles = profilesForFarmer(role.scopedFarmerId ?? "");
    const irrigate = profiles.filter((p) => p.irrigation.urgency === "Now" || p.irrigation.urgency === "1-2 days").length;
    return (
      <div>
        <PageHeader title="Field Data - Your Land Parcels" subtitle="Soil, weather, crop stage and irrigation advice for your parcels" icon={<Satellite size={20} />} />
        <div className="mb-4"><SimulatedTag /></div>
        {profiles.length === 0 ? (
          <Card><EmptyState icon={<Satellite size={20} />} title="No field readings yet" body="Simulated sensor readings appear here once land parcels are on record." /></Card>
        ) : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
              <StatCard label="Parcels reporting" value={String(profiles.length)} sub={`${profiles.reduce((s, p) => s + p.parcel.area_acres, 0).toFixed(1)} acres`} />
              <StatCard label="Avg. soil moisture" value={`${Math.round(avg(profiles.map((p) => p.reading.soil_moisture_pct)))}%`} />
              <StatCard label="Need irrigation soon" value={String(irrigate)} tone={irrigate ? "warn" : "good"} />
              <StatCard label="Crop greenness (NDVI)" value={avg(profiles.map((p) => p.ndvi)).toFixed(2)} sub="0.6 and above is healthy" />
              <StatCard label="Alerts" value={String(profiles.reduce((s, p) => s + p.flags.length, 0))} tone={profiles.some((p) => p.flags.length) ? "warn" : "good"} />
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">{profiles.map((p) => <ParcelCard key={p.parcel.parcel_id} p={p} />)}</div>
          </>
        )}
      </div>
    );
  }

  return <FieldDataOversightView />;
}

function FieldDataOversightView() {
  const { t } = useLang();
  const all = useMemo(() => allFieldProfiles(), []);
  const [f, setF] = useState({ q: "", district: "", crop: "", flag: "", source: "", sensor: "", stage: "" });
  const crops = [...new Set(all.map((p) => p.crop).filter(Boolean))] as string[];
  const stages = [...new Set(all.map((p) => p.stage))];
  const rows = all.filter((p) =>
    (!f.district || p.parcel.district === f.district) && (!f.crop || p.crop === f.crop) && (!f.source || p.parcel.irrigation_source === f.source) &&
    (!f.sensor || p.sensor.status === f.sensor) && (!f.stage || p.stage === f.stage) &&
    (!f.flag || p.flags.includes(f.flag)) &&
    (!f.q || p.parcel.parcel_id.toLowerCase().includes(f.q.toLowerCase()) || p.parcel.village.toLowerCase().includes(f.q.toLowerCase()) || (farmerById(p.parcel.farmer_id)?.name ?? "").toLowerCase().includes(f.q.toLowerCase()))
  );

  const k = useMemo(() => {
    const irrigate = rows.filter((p) => p.irrigation.urgency === "Now" || p.irrigation.urgency === "1-2 days");
    return {
      avgMoist: Math.round(avg(rows.map((p) => p.reading.soil_moisture_pct))),
      irrigate: irrigate.length,
      water: irrigate.reduce((s, p) => s + p.irrigation.mm * p.parcel.area_acres * 4.047, 0), // mm over acres -> m3 (1 mm on 1 acre = 4.047 m3)
      flagged: rows.filter((p) => p.flags.length).length,
      pest: rows.filter((p) => p.pest.level === "High").length,
      ndvi: avg(rows.map((p) => p.ndvi)),
      offline: rows.filter((p) => p.sensor.status === "Offline").length,
      lowBat: rows.filter((p) => p.sensor.status === "Low battery").length,
      ph: avg(rows.map((p) => p.soil.ph)),
      lowN: rows.filter((p) => p.soil.nLevel === "Low").length,
      saline: rows.filter((p) => p.soil.saline).length,
      rain7: avg(rows.map((p) => p.series.slice(-7).reduce((s, d) => s + d.rain, 0))),
      heat: rows.filter((p) => p.heatStress >= 60).length,
    };
  }, [rows]);

  const byDistrict = DISTRICTS.map((d) => {
    const r = rows.filter((p) => p.parcel.district === d);
    return { district: d, moisture: Math.round(avg(r.map((p) => p.reading.soil_moisture_pct))), ndvi: Math.round(avg(r.map((p) => p.ndvi)) * 100) / 100, flagged: r.filter((p) => p.flags.length).length, n: r.length };
  }).filter((d) => d.n);
  const flagCounts = ["Low Moisture", "Heat Stress", "Excess Rainfall", "High pest risk", "Low nitrogen", "Saline soil", "Sensor offline"].map((flag) => ({ name: t(flag), value: rows.filter((p) => p.flags.includes(flag)).length })).filter((x) => x.value);
  const trend = rows.length ? rows[0].series.map((_, i) => ({ label: rows[0].series[i].label, moisture: Math.round(avg(rows.map((p) => p.series[i].moisture))), rain: Math.round(avg(rows.map((p) => p.series[i].rain)) * 10) / 10, tmax: Math.round(avg(rows.map((p) => p.series[i].tmax)) * 10) / 10 })) : [];
  const byCrop = crops.map((c) => ({ crop: t(c), ndvi: Math.round(avg(rows.filter((p) => p.crop === c).map((p) => p.ndvi)) * 100) / 100, moisture: Math.round(avg(rows.filter((p) => p.crop === c).map((p) => p.reading.soil_moisture_pct))) }));
  const attention = [...rows].filter((p) => p.flags.length).sort((a, b) => b.flags.length - a.flags.length || b.waterStress - a.waterStress).slice(0, 15);
  const sensors = [...rows].filter((p) => p.sensor.status !== "Online").sort((a, b) => b.sensor.minutesAgo - a.sensor.minutesAgo).slice(0, 10);
  const sel = (v: string, set: (x: string) => void, opts: string[], all: string) => (
    <select className="input" value={v} onChange={(e) => set(e.target.value)}><option value="">{t(all)}</option>{opts.map((o) => <option key={o}>{o}</option>)}</select>
  );

  return (
    <div>
      <PageHeader title="Field Data Ingestion - Aggregate View" subtitle="Simulated soil, weather, crop and sensor data per land parcel, with irrigation, pest, nutrient and sensor-health KPIs" icon={<Satellite size={20} />} />
      <div className="mb-3"><SimulatedTag /></div>

      <Card className="mb-4">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
          <div className="relative col-span-2 md:col-span-1"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input className="input !pl-8" placeholder={t("Parcel, village, farmer")} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div>
          {sel(f.district, (v) => setF({ ...f, district: v }), DISTRICTS, "All districts")}
          {sel(f.crop, (v) => setF({ ...f, crop: v }), crops, "All crops")}
          {sel(f.stage, (v) => setF({ ...f, stage: v }), stages, "Any crop stage")}
          {sel(f.flag, (v) => setF({ ...f, flag: v }), ["Low Moisture", "Heat Stress", "Excess Rainfall", "High pest risk", "Low nitrogen", "Saline soil", "Sensor offline"], "Any alert")}
          {sel(f.source, (v) => setF({ ...f, source: v }), ["Canal", "Tube Well", "Rainfed"], "Any irrigation source")}
          {sel(f.sensor, (v) => setF({ ...f, sensor: v }), ["Online", "Low battery", "Offline"], "Any sensor status")}
        </div>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 mb-4">
        <StatCard label="Parcels reporting" value={String(rows.length)} />
        <StatCard label="Avg. Soil Moisture" value={`${k.avgMoist}%`} tone={k.avgMoist >= 30 ? "good" : "warn"} />
        <StatCard label="Need irrigation soon" value={String(k.irrigate)} sub={pct(k.irrigate, rows.length)} tone={k.irrigate ? "warn" : "good"} />
        <StatCard label="Water needed" value={`${Math.round(k.water).toLocaleString("en-IN")} m³`} sub="For those parcels" />
        <StatCard label="Flagged Readings" value={String(k.flagged)} tone={k.flagged ? "warn" : "good"} />
        <StatCard label="High pest risk" value={String(k.pest)} tone={k.pest ? "bad" : "good"} />
        <StatCard label="Crop greenness (NDVI)" value={k.ndvi.toFixed(2)} />
        <StatCard label="Avg. soil pH" value={k.ph.toFixed(1)} sub="6.5 to 7.5 is ideal" />
        <StatCard label="Low nitrogen" value={String(k.lowN)} sub={pct(k.lowN, rows.length)} tone={k.lowN ? "warn" : "good"} />
        <StatCard label="Saline soil" value={String(k.saline)} tone={k.saline ? "warn" : "good"} />
        <StatCard label="Heat-stressed parcels" value={String(k.heat)} tone={k.heat ? "warn" : "good"} />
        <StatCard label="Avg. rain, last 7 days" value={`${k.rain7.toFixed(0)} mm`} />
        <StatCard label="Sensors offline" value={String(k.offline)} tone={k.offline ? "bad" : "good"} sub={`${k.lowBat} low battery`} />
        <StatCard label="Data Source" value="Simulated" sub="No live sensor hardware connected" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mb-4">
        <ChartCard title="Soil moisture and rain trend" subtitle="Average across the parcels shown, last 30 days" rows={trend as unknown as Record<string, unknown>[]} filename="soil-moisture-and-rain-trend"><ResponsiveContainer width="100%" height={260}>
            <ComposedChart data={trend}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={4} />
              <YAxis yAxisId="m" tick={{ fontSize: 10 }} />
              <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar isAnimationActive={false} yAxisId="r" dataKey="rain" name="Rain (mm)" fill="#93C5FD" />
              <Line isAnimationActive={false} yAxisId="m" type="monotone" dataKey="moisture" name="Moisture (%)" stroke="#4E2A84" strokeWidth={2} dot={false} />
              <Line isAnimationActive={false} yAxisId="m" type="monotone" dataKey="tmax" name="Max temp (°C)" stroke="#EC6B24" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="District comparison" subtitle="Average moisture (%) and flagged parcels" rows={byDistrict as unknown as Record<string, unknown>[]} filename="district-comparison"><ResponsiveContainer width="100%" height={260}>
            <BarChart data={byDistrict}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="district" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar isAnimationActive={false} dataKey="moisture" name="Moisture %" fill="#4E2A84" radius={[4, 4, 0, 0]} />
              <Bar isAnimationActive={false} dataKey="flagged" name="Flagged parcels" fill="#EC6B24" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Alerts by type" rows={flagCounts as unknown as Record<string, unknown>[]} filename="alerts-by-type"><ResponsiveContainer width="100%" height={240}>
            <PieChart>
              <Pie data={flagCounts} dataKey="value" nameKey="name" innerRadius={45} outerRadius={85} isAnimationActive={false}>
                {flagCounts.map((_, i) => <Cell key={i} fill={["#D97706", "#EC6B24", "#2563EB", "#DC2626", "#7B5AA6", "#6B6478", "#0F766E"][i % 7]} />)}
              </Pie>
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Crop greenness and moisture by crop" subtitle="NDVI (x100) and moisture %"><ResponsiveContainer width="100%" height={240}>
            <BarChart data={byCrop.map((c) => ({ ...c, ndvi: Math.round(c.ndvi * 100) }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="crop" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar isAnimationActive={false} dataKey="ndvi" name="NDVI x100" fill="#16A34A" radius={[4, 4, 0, 0]} />
              <Bar isAnimationActive={false} dataKey="moisture" name="Moisture %" fill="#4E2A84" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer></ChartCard>
      </div>

      <Card className="mb-4">
        <SectionHeader title="Parcels needing attention" subtitle="Most alerts first. Showing up to 15." right={<CsvButton filename="parcels-needing-attention" rows={attention.map((p) => ({ Parcel: p.parcel.parcel_id, Farmer: farmerById(p.parcel.farmer_id)?.name ?? "", District: p.parcel.district, Crop: p.crop ?? "", Stage: p.stage, "Moisture %": p.reading.soil_moisture_pct, Irrigation: p.irrigation.urgency, "Pest risk": p.pest.level, Alerts: p.flags.join("; ") }))} />} />
        {attention.length === 0 ? (
          <EmptyState icon={<Satellite size={20} />} title="No alerts" body="No parcel in this filter has an active alert." />
        ) : (
          <Table>
            <thead><tr><Th>Parcel</Th><Th>Farmer</Th><Th>District</Th><Th>Crop and stage</Th><Th>Moisture</Th><Th>Irrigation</Th><Th>Pest risk</Th><Th>Alerts</Th></tr></thead>
            <tbody>
              {attention.map((p) => (
                <tr key={p.parcel.parcel_id}>
                  <Td className="text-xs font-medium">{p.parcel.parcel_id}<div className="subtle text-[11px]">{p.parcel.village}</div></Td>
                  <Td className="text-xs">{farmerById(p.parcel.farmer_id)?.name}</Td>
                  <Td className="text-xs">{p.parcel.district}</Td>
                  <Td className="text-xs">{p.crop ?? "-"}<div className="subtle text-[11px]">{p.stage}</div></Td>
                  <Td>{p.reading.soil_moisture_pct}%</Td>
                  <Td><Badge tone={URGENCY_TONE[p.irrigation.urgency]}>{p.irrigation.urgency}</Badge></Td>
                  <Td><Badge tone={LEVEL_TONE[p.pest.level]}>{p.pest.level}</Badge></Td>
                  <Td><div className="flex gap-1 flex-wrap">{p.flags.map((x) => <Badge key={x} tone={flagTone(x)}>{x}</Badge>)}</div></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card>
          <SectionHeader title="Sensor health" subtitle="Offline and low-battery devices, longest silent first" />
          {sensors.length === 0 ? <p className="subtle">All sensors in this filter are online.</p> : (
            <Table>
              <thead><tr><Th>Sensor</Th><Th>Parcel</Th><Th>Status</Th><Th>Battery</Th><Th>Last seen</Th></tr></thead>
              <tbody>
                {sensors.map((p) => (
                  <tr key={p.sensor.id}>
                    <Td className="text-xs font-mono">{p.sensor.id}</Td>
                    <Td className="text-xs">{p.parcel.village}, {p.parcel.district}</Td>
                    <Td><Badge tone={p.sensor.status === "Offline" ? "bad" : "warn"}>{p.sensor.status}</Badge></Td>
                    <Td>{p.sensor.battery}%</Td>
                    <Td className="text-xs">{ago(p.sensor.minutesAgo)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        <Card>
          <SectionHeader title="All parcels" subtitle={`${rows.length} parcel(s). First 40 shown.`} />
          <div className="max-h-96 overflow-y-auto">
            <Table>
              <thead><tr><Th>Parcel</Th><Th>District</Th><Th>Moisture</Th><Th>Temp</Th><Th>NDVI</Th><Th>pH</Th></tr></thead>
              <tbody>
                {rows.slice(0, 40).map((p) => (
                  <tr key={p.parcel.parcel_id}>
                    <Td className="text-xs">{p.parcel.parcel_id}</Td>
                    <Td className="text-xs">{p.parcel.district}</Td>
                    <Td>{p.reading.soil_moisture_pct}%</Td>
                    <Td>{p.reading.ambient_temperature_c}°C</Td>
                    <Td>{p.ndvi.toFixed(2)}</Td>
                    <Td>{p.soil.ph}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Card>
      </div>
    </div>
  );
}
