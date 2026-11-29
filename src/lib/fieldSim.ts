// Simulated field intelligence per land parcel: 30-day sensor history, soil health, crop stage and
// vegetation index, pest and stress risk, irrigation advice, a 5-day forecast and sensor health.
// It starts from the seeded sensor reading for each parcel so today's numbers match the rest of the
// app, then derives everything else deterministically. No random numbers, no real sensors.

import { cropPlans, fieldSensorReadings, landParcels, TODAY } from "../data/seed";
import type { Crop, FieldSensorReading, LandParcel } from "../data/types";
import { hash01 } from "./geo";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type Level = "Low" | "Medium" | "High";

export interface FieldDay {
  date: string;
  label: string;
  moisture: number;
  rain: number;
  tmax: number;
  tmin: number;
  humidity: number;
  et0: number;
}

export interface SoilHealth {
  ph: number;
  ec: number; // dS/m
  oc: number; // organic carbon %
  n: number; // available N, kg/ha
  p: number; // available P, kg/ha
  k: number; // available K, kg/ha
  nLevel: Level;
  pLevel: Level;
  kLevel: Level;
  ocLevel: Level;
  saline: boolean;
}

export interface FieldProfile {
  parcel: LandParcel;
  reading: FieldSensorReading;
  crop: Crop | null;
  stage: string;
  daysAfterSowing: number | null;
  ndvi: number;
  series: FieldDay[];
  soil: SoilHealth;
  wind: number;
  leafWetnessHrs: number;
  et0: number;
  solar: number;
  pest: { name: string; score: number; level: Level };
  heatStress: number;
  waterStress: number;
  irrigation: { urgency: "Now" | "1-2 days" | "3-4 days" | "Not needed"; mm: number; threshold: number };
  forecast: { label: string; rain: number; tmax: number }[];
  sensor: { id: string; battery: number; signal: Level; minutesAgo: number; status: "Online" | "Low battery" | "Offline" };
  flags: string[];
}

// Volumetric soil moisture below which the crop is considered to need water.
export const MOISTURE_THRESHOLD: Record<Crop, number> = { Tomato: 40, Potato: 38, Onion: 35, Guava: 30, Kinnow: 32, Mango: 28 };

const PEST: Record<Crop, string> = {
  Tomato: "Leaf curl virus (whitefly)",
  Potato: "Late blight",
  Onion: "Purple blotch",
  Guava: "Fruit fly",
  Kinnow: "Citrus psylla and canker",
  Mango: "Hopper and powdery mildew",
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const level = (score: number): Level => (score >= 70 ? "High" : score >= 40 ? "Medium" : "Low");
const SALINE_DISTRICTS = ["Sirsa", "Hisar"];

function stageFor(das: number | null): { stage: string; ndvi: number } {
  if (das === null) return { stage: "No crop plan", ndvi: 0.2 };
  if (das < 0) return { stage: "Pre-sowing", ndvi: 0.18 };
  if (das < 20) return { stage: "Establishment", ndvi: 0.32 };
  if (das < 55) return { stage: "Vegetative growth", ndvi: 0.62 };
  if (das < 85) return { stage: "Flowering and fruit set", ndvi: 0.74 };
  if (das < 120) return { stage: "Fruit development", ndvi: 0.7 };
  return { stage: "Harvest ready", ndvi: 0.55 };
}

function build(parcel: LandParcel): FieldProfile {
  const reading = fieldSensorReadings.find((r) => r.parcel_id === parcel.parcel_id)!;
  const h = (k: string) => hash01(`${parcel.parcel_id}:${k}`);
  const plan = cropPlans.find((p) => p.parcel_id === parcel.parcel_id && p.status !== "Planned") ?? cropPlans.find((p) => p.parcel_id === parcel.parcel_id);
  const crop = plan?.crop ?? null;
  const das = plan ? Math.round((TODAY.getTime() - new Date(plan.sowing_date).getTime()) / 86400000) : null;
  const { stage, ndvi: baseNdvi } = stageFor(das);
  const ndvi = Math.round(clamp(baseNdvi + (h("ndvi") - 0.5) * 0.14 - (reading.advisory_flag === "Low Moisture" ? 0.08 : 0), 0.1, 0.9) * 100) / 100;
  const phase = h("ph") * 6.28;

  const series: FieldDay[] = Array.from({ length: 30 }, (_, t) => {
    const f = (29 - t) / 29; // 0 on the last day so the series ends on the real reading
    const d = new Date(TODAY);
    d.setDate(d.getDate() - (29 - t));
    const hr = (k: string) => hash01(`${parcel.parcel_id}:${k}:${t}`);
    const rain = t === 29 ? reading.rainfall_mm_24h : hr("r") < 0.17 ? Math.round(4 + hr("r2") * 36) : 0;
    const tmax = t === 29 ? reading.ambient_temperature_c : Math.round((reading.ambient_temperature_c + Math.sin(t / 6 + phase) * 3 * f + (hr("t") - 0.5) * 3) * 10) / 10;
    const moisture = t === 29 ? reading.soil_moisture_pct : Math.round(clamp(reading.soil_moisture_pct + f * (Math.sin(t / 4 + phase) * 9 + (hr("m") - 0.5) * 6) + (rain > 0 ? 4 : 0), 5, 90));
    const humidity = t === 29 ? reading.humidity_pct : Math.round(clamp(reading.humidity_pct + f * (Math.sin(t / 5 + phase) * 12 + (hr("h") - 0.5) * 8), 20, 98));
    const tmin = Math.round((tmax - 8 - hr("n") * 4) * 10) / 10;
    return {
      date: d.toISOString().slice(0, 10),
      label: `${d.getDate()} ${MONTHS[d.getMonth()]}`,
      moisture,
      rain,
      tmax,
      tmin,
      humidity,
      et0: Math.round(Math.max(1.5, 0.12 * ((tmax + tmin) / 2 - 8) + (hr("e") - 0.5) * 0.8) * 10) / 10,
    };
  });

  const saline = SALINE_DISTRICTS.includes(parcel.district);
  const ph = Math.round((6.4 + h("ph2") * 1.7 + (saline ? 0.3 : 0)) * 10) / 10;
  const ec = Math.round((0.4 + h("ec") * 1.5 + (saline ? 0.7 : 0)) * 100) / 100;
  const oc = Math.round((0.25 + h("oc") * 0.6) * 100) / 100;
  const n = Math.round(150 + h("n") * 320);
  const p = Math.round(7 + h("p") * 34);
  const k = Math.round(90 + h("k") * 300);
  const soil: SoilHealth = {
    ph, ec, oc, n, p, k, saline: ec > 2,
    nLevel: n < 280 ? "Low" : n < 560 ? "Medium" : "High",
    pLevel: p < 10 ? "Low" : p < 25 ? "Medium" : "High",
    kLevel: k < 110 ? "Low" : k < 280 ? "Medium" : "High",
    ocLevel: oc < 0.5 ? "Low" : oc < 0.75 ? "Medium" : "High",
  };

  const tmean = (reading.ambient_temperature_c + series[29].tmin) / 2;
  const pestScore = crop ? Math.round(clamp(0.5 * reading.humidity_pct + 1.2 * Math.max(0, tmean - 22) + h("pest") * 18 - (stage === "Pre-sowing" ? 25 : 0), 0, 100)) : 0;
  const heatStress = Math.round(clamp((reading.ambient_temperature_c - 30) * 9 + h("heat") * 8, 0, 100));
  const threshold = crop ? MOISTURE_THRESHOLD[crop] : 30;
  const waterStress = Math.round(clamp(((threshold - reading.soil_moisture_pct) / threshold) * 160 + 10, 0, 100));

  const forecast = Array.from({ length: 5 }, (_, i) => {
    const d = new Date(TODAY);
    d.setDate(d.getDate() + i + 1);
    const hf = (k: string) => hash01(`${parcel.parcel_id}:f${k}:${i}`);
    return { label: `${d.getDate()} ${MONTHS[d.getMonth()]}`, rain: hf("r") < 0.3 ? Math.round(4 + hf("r2") * 28) : 0, tmax: Math.round(reading.ambient_temperature_c - 3 + hf("t") * 6) };
  });
  const rainSoon = forecast.slice(0, 2).some((f) => f.rain >= 10);
  const gap = threshold - reading.soil_moisture_pct;
  const urgency: FieldProfile["irrigation"]["urgency"] = !crop || rainSoon ? "Not needed" : gap > 8 ? "Now" : gap > 3 ? "1-2 days" : gap > -3 ? "3-4 days" : "Not needed";
  const mm = urgency === "Not needed" || urgency === "3-4 days" ? 0 : Math.round(Math.max(0, threshold + 10 - reading.soil_moisture_pct) * 1.2);

  const battery = Math.round(15 + h("bat") * 85);
  const offline = h("off") < 0.06;
  const minutesAgo = offline ? Math.round(600 + h("offm") * 1500) : Math.max(1, Math.round((TODAY.getTime() - new Date(reading.recorded_at).getTime()) / 60000));
  const sensor = {
    id: `HF-S-${parcel.parcel_id.slice(3)}`,
    battery,
    signal: (h("sig") < 0.25 ? "Low" : h("sig") < 0.7 ? "Medium" : "High") as Level,
    minutesAgo,
    status: (offline ? "Offline" : battery < 25 ? "Low battery" : "Online") as FieldProfile["sensor"]["status"],
  };

  const flags: string[] = [];
  if (reading.advisory_flag !== "Normal") flags.push(reading.advisory_flag);
  if (pestScore >= 70) flags.push("High pest risk");
  if (soil.nLevel === "Low") flags.push("Low nitrogen");
  if (soil.saline) flags.push("Saline soil");
  if (sensor.status === "Offline") flags.push("Sensor offline");

  return {
    parcel, reading, crop, stage, daysAfterSowing: das, ndvi, series, soil,
    wind: Math.round(5 + h("wind") * 18),
    leafWetnessHrs: Math.round(clamp(reading.humidity_pct / 8 + h("lw") * 3, 0, 14)),
    et0: series[29].et0,
    solar: Math.round(16 + h("sol") * 10),
    pest: { name: crop ? PEST[crop] : "-", score: pestScore, level: level(pestScore) },
    heatStress, waterStress,
    irrigation: { urgency, mm, threshold },
    forecast, sensor, flags,
  };
}

let cache: FieldProfile[] | null = null;
export function allFieldProfiles(): FieldProfile[] {
  cache ??= landParcels.filter((p) => fieldSensorReadings.some((r) => r.parcel_id === p.parcel_id)).map(build);
  return cache;
}

export function profilesForFarmer(farmerId: string): FieldProfile[] {
  return allFieldProfiles().filter((p) => p.parcel.farmer_id === farmerId);
}

export const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
