import { outcomeKpis } from "../lib/intelligence";
import { Card, IllustrativeTag } from "./ui";
import { Sparkline } from "./charts";
import { orders, producerGroups } from "../data/seed";
import { useLang } from "../lib/i18n";

const TONE_TEXT = {
  good: "text-good",
  warn: "text-warn",
  bad: "text-bad",
  neutral: "text-muted",
} as const;

// Leadership outcome KPIs, shown as the first row of the statewide view.
// Daily series behind the small trend lines. Only the computed tiles have one.
function sparkFor(key: string): number[] | undefined {
  const live = orders.filter((o) => o.status !== "Cancelled");
  const days = [...new Set(live.map((o) => o.placed_on))].sort();
  if (key === "volume") return days.map((d) => live.filter((o) => o.placed_on <= d).reduce((s, o) => s + o.quantity_qtl, 0));
  if (key === "realisation") return days.map((d) => { const day = live.filter((o) => o.placed_on === d); const q = day.reduce((s, o) => s + o.quantity_qtl, 0); return q ? day.reduce((s, o) => s + o.quantity_qtl * o.agreed_price_per_qtl, 0) / q : 0; });
  if (key === "pg-linkage") return days.map((d) => new Set(live.filter((o) => o.placed_on <= d).map((o) => o.pg_id).filter(Boolean)).size / producerGroups.length);
  return undefined;
}

export function OutcomeKpiRow() {
  const kpis = outcomeKpis();
  const { t } = useLang();
  return (
    <section className="mb-5">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
        <h2 className="section-title text-base">{t("Programme outcomes")}</h2>
        <IllustrativeTag />
      </div>
      <p className="subtle mb-3">
        Is the programme improving farmer outcomes, market linkage and value-chain utilisation? These values are
        simulated and do not show impact already achieved.
      </p>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((k) => (
          <Card key={k.key}>
            <div className="flex items-start justify-between gap-2">
              <div className="subtle text-[11px] leading-snug min-h-[2.5rem]">{t(k.label)}</div>
              {sparkFor(k.key) && <Sparkline data={sparkFor(k.key)!} width={56} height={22} />}
            </div>
            <div className="text-sm font-bold text-ink mt-1 leading-snug">{k.value}</div>
            <div className={`text-xs font-semibold mt-1 ${TONE_TEXT[k.tone]}`}>{k.detail}</div>
            <div className="text-[10px] text-muted mt-2">{t(k.basis)}</div>
          </Card>
        ))}
      </div>
      <p className="subtle text-xs mt-2">
        Future KPI, not shown: farmer realisation or income per acre trend, once season-on-season data is attributable.
      </p>
    </section>
  );
}
