// Simulated market data for the Market Signals & Advisory screens: daily price series, mandi price
// board, supply-demand and a crop-calendar advisory feed. Everything is derived deterministically
// from crop, place and date, draws no random numbers, and is labelled simulated wherever shown.

import { BASE_PRICE_PER_QTL, TODAY, buyerRequirements, marketSignals, advisories as seededAdvisories } from "../data/seed";
import { HARYANA_MANDIS } from "../data/haryanaMaster";
import type { Crop, District } from "../data/types";
import { hash01 } from "./geo";
import { productionPlanRows } from "./intelligence";

export const MARKET_CROPS: Crop[] = ["Kinnow", "Guava", "Mango", "Tomato", "Potato", "Onion"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Typical price swing per crop: perishables move more than storable crops.
const VOLATILITY: Record<Crop, number> = { Tomato: 0.09, Mango: 0.07, Guava: 0.06, Onion: 0.06, Kinnow: 0.045, Potato: 0.035 };

function driftFor(crop: Crop, district?: District): number {
  const sig = marketSignals.filter((s) => s.crop === crop && (!district || s.district === district));
  return sig.length ? sig.reduce((s, x) => s + x.price_change_pct, 0) / sig.length / 100 : 0;
}

export interface PricePoint {
  date: string;
  label: string;
  price: number;
}

export function priceSeries(crop: Crop, days = 30, district?: District): PricePoint[] {
  const base = BASE_PRICE_PER_QTL[crop] * (district ? 0.97 + hash01(`${district}:${crop}`) * 0.06 : 1);
  const phase = hash01(crop) * 6.28;
  const drift = Math.max(-0.35, Math.min(0.35, driftFor(crop, district)));
  return Array.from({ length: days }, (_, t) => {
    const d = new Date(TODAY);
    d.setDate(d.getDate() - (days - 1 - t));
    const wave = VOLATILITY[crop] * Math.sin(t / 3.5 + phase);
    const noise = (hash01(`${crop}:${district ?? "all"}:${t}`) - 0.5) * 0.02;
    return {
      date: d.toISOString().slice(0, 10),
      label: `${d.getDate()} ${MONTHS[d.getMonth()]}`,
      price: Math.round(base * (1 + wave + drift * (t / (days - 1)) + noise)),
    };
  });
}

export interface PriceSummary {
  crop: Crop;
  latest: number;
  weekAgo: number;
  monthAgo: number;
  weekChangePct: number;
  monthChangePct: number;
  high30: number;
  low30: number;
  volatilityPct: number;
  advice: "Sell now" | "Hold" | "Watch";
}

export function priceSummary(crop: Crop, district?: District): PriceSummary {
  const s = priceSeries(crop, 30, district).map((p) => p.price);
  const latest = s[s.length - 1];
  const weekAgo = s[s.length - 8];
  const monthAgo = s[0];
  const weekChangePct = Math.round(((latest - weekAgo) / weekAgo) * 1000) / 10;
  const monthChangePct = Math.round(((latest - monthAgo) / monthAgo) * 1000) / 10;
  const mean = s.reduce((a, b) => a + b, 0) / s.length;
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / s.length);
  // Indicative rule only: sell into strength, hold into a dip, otherwise watch.
  const advice = weekChangePct >= 3 && latest >= mean ? "Sell now" : weekChangePct <= -3 ? "Hold" : "Watch";
  return { crop, latest, weekAgo, monthAgo, weekChangePct, monthChangePct, high30: Math.max(...s), low30: Math.min(...s), volatilityPct: Math.round((sd / mean) * 1000) / 10, advice };
}

export interface MandiPrice {
  mandi: string;
  district: string;
  lat: number;
  lng: number;
  crop: Crop;
  modal: number;
  min: number;
  max: number;
  arrivals_qtl: number;
  changePct: number;
}

// Simulated e-Kharid style mandi price board: each mandi trades around the state price.
export function mandiPrices(): MandiPrice[] {
  return HARYANA_MANDIS.flatMap((m) =>
    MARKET_CROPS.map((crop) => {
      const state = priceSeries(crop, 30);
      const today = state[29].price;
      const h = (k: string) => hash01(`${m.name}:${crop}:${k}`);
      const modal = Math.round((today * (0.94 + h("p") * 0.12)) / 5) * 5;
      return {
        mandi: m.name,
        district: m.district,
        lat: m.lat,
        lng: m.lng,
        crop,
        modal,
        min: Math.round((modal * (0.88 + h("a") * 0.05)) / 5) * 5,
        max: Math.round((modal * (1.06 + h("b") * 0.08)) / 5) * 5,
        arrivals_qtl: Math.round(30 + h("q") * 420),
        changePct: Math.round((h("c") - 0.5) * 120) / 10,
      };
    })
  );
}

// ---------- Supply, demand and the crop matrix ----------

export interface CropBalance {
  crop: Crop;
  supply: number;
  demand: number;
  gap: number;
}

export function cropBalance(district?: District): CropBalance[] {
  const rows = productionPlanRows().filter((r) => !district || r.district === district);
  return MARKET_CROPS.map((crop) => {
    const supply = rows.filter((r) => r.crop === crop).reduce((s, r) => s + r.expected_qtl, 0);
    const demand = buyerRequirements
      .filter((r) => r.crop === crop && (!district || r.district_preference.includes(district)))
      .reduce((s, r) => s + r.quantity_qtl, 0);
    return { crop, supply, demand, gap: supply - demand };
  });
}

// ---------- Advisory feed ----------

export type Severity = "High" | "Medium" | "Low";

export interface AdvisoryItem {
  id: string;
  crop: Crop | "All";
  title: string;
  body: string;
  severity: Severity;
  category: "Pest and disease" | "Weather" | "Market" | "Crop calendar" | "Scheme";
  source: string;
  districts: District[] | null; // null = statewide
  months: number[]; // 0-based months in which it applies
}

// Indicative crop-calendar advisories. They show what the feed would carry; real advisories come
// from the Department and PMU/DPMU through the Advisories screen.
const CALENDAR: AdvisoryItem[] = [
  { id: "CAL-01", crop: "Tomato", title: "Tomato leaf curl virus: whitefly watch", body: "Warm, humid weather raises whitefly numbers. Use certified virus-free seedlings, yellow sticky traps at 10 per acre, and rotate insecticide groups.", severity: "High", category: "Pest and disease", source: "Crop calendar (indicative)", districts: ["Karnal", "Panipat", "Kurukshetra"], months: [6, 7, 8, 9] },
  { id: "CAL-02", crop: "Tomato", title: "Tomato: stake and prune before fruit set", body: "Staking and removing lower leaves improves airflow and cuts early blight. Irrigate lightly and regularly, not in heavy doses.", severity: "Low", category: "Crop calendar", source: "Crop calendar (indicative)", districts: null, months: [7, 8, 9, 10] },
  { id: "CAL-03", crop: "Onion", title: "Onion purple blotch after humid spells", body: "Spray a recommended fungicide at the first sign of purple spots. Avoid overhead irrigation in the evening.", severity: "Medium", category: "Pest and disease", source: "Crop calendar (indicative)", districts: ["Sirsa", "Hisar", "Kurukshetra"], months: [7, 8, 9] },
  { id: "CAL-04", crop: "Onion", title: "Plan Rabi onion nursery", body: "Sow nursery from the last week of September for transplanting in November. Buy seed from a certified source early.", severity: "Low", category: "Crop calendar", source: "Crop calendar (indicative)", districts: null, months: [7, 8] },
  { id: "CAL-05", crop: "Guava", title: "Guava fruit fly: set traps now", body: "Place methyl eugenol traps at 8 to 10 per acre, collect and bury fallen fruit weekly, and bag fruit where practical.", severity: "High", category: "Pest and disease", source: "Crop calendar (indicative)", districts: ["Karnal", "Ambala", "Panipat"], months: [6, 7, 8, 9] },
  { id: "CAL-06", crop: "Kinnow", title: "Kinnow fruit drop: balanced feeding and light irrigation", body: "Avoid water stress during fruit development and keep potassium and zinc balanced to reduce fruit drop before harvest.", severity: "Medium", category: "Weather", source: "Crop calendar (indicative)", districts: ["Sirsa", "Hisar"], months: [7, 8, 9, 10] },
  { id: "CAL-07", crop: "Kinnow", title: "Kinnow harvest and grading window", body: "Pick on colour and sugar-acid ratio, grade into A, B and C before dispatch, and book packhouse slots ahead of the peak.", severity: "Medium", category: "Market", source: "Crop calendar (indicative)", districts: ["Sirsa", "Hisar"], months: [10, 11, 0, 1] },
  { id: "CAL-08", crop: "Potato", title: "Potato: prepare for Rabi sowing and watch late blight", body: "Treat seed tubers, plan sowing for mid-October, and spray protectively if cool, cloudy, humid weather is forecast.", severity: "Medium", category: "Crop calendar", source: "Crop calendar (indicative)", districts: ["Karnal", "Kurukshetra", "Panipat"], months: [8, 9, 10] },
  { id: "CAL-09", crop: "Mango", title: "Mango: orchard cleaning and pruning", body: "After harvest, prune dead wood, clean the orchard floor, and apply the post-harvest nutrient dose to prepare for the next flowering.", severity: "Low", category: "Crop calendar", source: "Crop calendar (indicative)", districts: ["Ambala"], months: [6, 7, 8] },
  { id: "CAL-10", crop: "All", title: "Heavy rain spells: drain fields and delay spraying", body: "Open drainage channels before forecast rain. Spray only in dry windows, or rain will wash product off and waste money.", severity: "Medium", category: "Weather", source: "Weather (simulated)", districts: null, months: [5, 6, 7, 8] },
  { id: "CAL-11", crop: "All", title: "Register for Meri Fasal Mera Byora before selling", body: "Registered crop area is needed for price-deficiency and Bhavantar Bharpai claims. Check your registration with your PG manager.", severity: "Medium", category: "Scheme", source: "Scheme calendar (indicative)", districts: null, months: [7, 8, 9, 10] },
];

export interface FeedAdvisory extends AdvisoryItem {
  issued?: string;
  official: boolean;
}

// Official advisories from the seeded PMU/DPMU list, plus indicative calendar items for the month.
export function advisoryFeed({ crops, district }: { crops?: Crop[]; district?: District } = {}): FeedAdvisory[] {
  const month = TODAY.getMonth();
  const official: FeedAdvisory[] = seededAdvisories.map((a) => ({
    id: a.advisory_id,
    crop: a.target_crop ?? "All",
    title: a.title,
    body: a.body,
    severity: a.target === "Specific Crop" ? "High" : "Medium",
    category: a.title.toLowerCase().includes("mfmb") ? "Scheme" : a.title.toLowerCase().includes("harvest") ? "Market" : "Pest and disease",
    source: a.issuing_authority,
    districts: a.target_district ? [a.target_district] : null,
    months: [],
    issued: a.issued_on,
    official: true,
  }));
  const calendar: FeedAdvisory[] = CALENDAR.filter((c) => c.months.includes(month)).map((c) => ({ ...c, official: false }));
  const rank: Record<Severity, number> = { High: 0, Medium: 1, Low: 2 };
  return [...official, ...calendar]
    .filter((a) => (!crops || a.crop === "All" || crops.includes(a.crop)) && (!district || !a.districts || a.districts.includes(district)))
    .sort((a, b) => Number(b.official) - Number(a.official) || rank[a.severity] - rank[b.severity]);
}
