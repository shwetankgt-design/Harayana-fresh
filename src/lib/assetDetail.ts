// Operational detail per asset. Captured assets use what the field team entered. Seeded assets get
// stable illustrative values derived from their ID, so the demo looks the same on every run.

import type { AssetRecord } from "../data/registry";
import type { AssetType } from "../data/haryanaMaster";
import { hash01 } from "./geo";

export interface AssetDetail {
  utilisation_pct: number; // 0 when not operational or unknown
  throughput_mt_month: number;
  investment_inr_lakh: number;
  condition: string;
  last_inspection: string;
  manager: string;
  power_backup: string;
  temperature: string;
  operating_season: string;
  illustrative: boolean;
}

const INVESTMENT_RANGE: Record<AssetType, [number, number]> = {
  "Integrated Pack House (Hub)": [250, 600],
  "Collection Centre (Spoke)": [15, 45],
  "Cold Storage": [150, 450],
  "Ripening Chamber": [40, 90],
  "Processing Unit": [120, 300],
  "Fulfilment Centre": [80, 200],
  "APMC Mandi": [0, 0],
};

const SEASON: Record<AssetType, string> = {
  "Integrated Pack House (Hub)": "Year-round",
  "Collection Centre (Spoke)": "Harvest seasons",
  "Cold Storage": "Year-round",
  "Ripening Chamber": "Apr-Aug (mango), Sep-Jan (banana, papaya)",
  "Processing Unit": "Dec-Mar (kinnow)",
  "Fulfilment Centre": "Year-round",
  "APMC Mandi": "Year-round",
};

const num = (s: string | undefined) => {
  const n = parseFloat(s ?? "");
  return Number.isFinite(n) ? n : 0;
};

export function assetDetail(a: AssetRecord): AssetDetail {
  const temperature = a.type === "Cold Storage" ? "0 to 4 °C" : a.type === "Ripening Chamber" ? "14 to 20 °C" : "-";
  if (a.source === "captured") {
    return {
      utilisation_pct: num(a.utilisation_pct),
      throughput_mt_month: Math.round((num(a.utilisation_pct) / 100) * num(a.capacity_mt) * (a.type === "Cold Storage" ? 1 : 26)),
      investment_inr_lakh: num(a.investment_inr_lakh),
      condition: a.condition || "-",
      last_inspection: a.last_inspection || "-",
      manager: a.manager || "-",
      power_backup: a.power_backup || "-",
      temperature,
      operating_season: SEASON[a.type],
      illustrative: false,
    };
  }
  const h = (k: string) => hash01(`${a.asset_id}:${k}`);
  const operational = a.status === "Operational";
  const util = a.type === "APMC Mandi" || !operational ? 0 : Math.round(45 + h("u") * 50);
  const [lo, hi] = INVESTMENT_RANGE[a.type];
  const capacity = num(a.capacity_mt);
  return {
    utilisation_pct: util,
    // Per-day assets run about 26 days a month; storage throughput is the occupied share.
    throughput_mt_month: Math.round((util / 100) * capacity * (a.type === "Cold Storage" ? 1 : 26)),
    investment_inr_lakh: Math.round(lo + h("i") * (hi - lo)),
    condition: !operational ? "-" : h("c") > 0.85 ? "Needs repair" : h("c") > 0.55 ? "Fair" : "Good",
    last_inspection: operational ? `2026-${String(1 + Math.floor(h("d") * 7)).padStart(2, "0")}-${String(1 + Math.floor(h("e") * 27)).padStart(2, "0")}` : "-",
    manager: a.owner === "Producer Group" ? "PG Manager" : a.owner === "Private" ? "Private operator" : `${a.owner} officer`,
    power_backup: a.type === "APMC Mandi" ? "-" : h("p") > 0.3 ? "Yes" : "No",
    temperature,
    operating_season: SEASON[a.type],
    illustrative: true,
  };
}

export function utilisationBand(u: number): string {
  if (u === 0) return "Not operating";
  if (u < 60) return "Under 60%";
  if (u < 80) return "60-80%";
  return "80% and above";
}
