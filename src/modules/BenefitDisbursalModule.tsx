import { Fragment, useMemo, useState } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend } from "recharts";
import { Landmark, ChevronDown, ChevronUp } from "lucide-react";
import { Badge, Card, PageHeader, SectionHeader, SimulatedTag, StatCard, Table, Td, Th } from "../components/ui";
import { benefitRecords, farmerById, pgById, TODAY } from "../data/seed";
import type { BenefitRecord, BenefitScheme, BenefitStatus, District } from "../data/types";
import { formatDate, formatINR } from "../lib/format";
import { useLang } from "../lib/i18n";
import { ChartCard, ChartTooltip, CsvButton } from "../components/charts";

const STATUSES: BenefitStatus[] = ["Applied", "Under Verification", "Sanctioned", "Disbursed", "Rejected"];
const SCHEMES: BenefitScheme[] = ["MFMB Price Deficiency Payment", "MFMB Bhavantar Bharpai", "MFMB Input Subsidy"];
const COLORS = ["#4E2A84", "#EC6B24", "#16A34A", "#2563EB", "#DC2626"];
const STATUS_TONE: Record<BenefitStatus, "neutral" | "orange" | "warn" | "good" | "bad"> = {
  Applied: "neutral",
  "Under Verification": "orange",
  Sanctioned: "warn",
  Disbursed: "good",
  Rejected: "bad",
};

const days = (from: string, to: Date | string) => Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000));
const isPending = (b: BenefitRecord) => b.status === "Applied" || b.status === "Under Verification";

// PMU / DPMU beneficiary dashboard: claims, money flow, ageing and equity across districts and schemes.
export default function BenefitDisbursalModule() {
  const { t } = useLang();
  const [district, setDistrict] = useState<"" | District>("");
  const [scheme, setScheme] = useState<"" | BenefitScheme>("");
  const [status, setStatus] = useState<"" | BenefitStatus>("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const rows = benefitRecords.filter((b) => (!district || b.district === district) && (!scheme || b.scheme === scheme) && (!status || b.status === status));

  const k = useMemo(() => {
    const claimed = rows.reduce((s, b) => s + b.amount_claimed, 0);
    const sanctioned = rows.reduce((s, b) => s + (b.amount_sanctioned ?? 0), 0);
    const disbursed = rows.reduce((s, b) => s + (b.amount_disbursed ?? 0), 0);
    const pending = rows.filter(isPending);
    const decided = rows.filter((b) => !isPending(b));
    const paid = rows.filter((b) => b.disbursed_on);
    const farmers = new Set(rows.map((b) => b.farmer_id));
    const women = [...farmers].filter((id) => farmerById(id)?.gender === "Female").length;
    return {
      claimed, sanctioned, disbursed, pending, decided, farmers: farmers.size, women,
      approval: decided.length ? Math.round((decided.filter((b) => b.status !== "Rejected").length / decided.length) * 100) : 0,
      avgDays: paid.length ? Math.round(paid.reduce((s, b) => s + days(b.applied_on, b.disbursed_on!), 0) / paid.length) : 0,
      pendingAmount: pending.reduce((s, b) => s + b.amount_claimed, 0),
      rejected: rows.filter((b) => b.status === "Rejected").length,
    };
  }, [rows]);

  const districts = [...new Set(benefitRecords.map((b) => b.district))].sort();
  const byDistrict = districts.map((d) => {
    const r = rows.filter((b) => b.district === d);
    return {
      district: d,
      claims: r.length,
      farmers: new Set(r.map((b) => b.farmer_id)).size,
      claimed: r.reduce((s, b) => s + b.amount_claimed, 0),
      disbursedK: Math.round(r.reduce((s, b) => s + (b.amount_disbursed ?? 0), 0) / 1000),
      pendingK: Math.round(r.filter(isPending).reduce((s, b) => s + b.amount_claimed, 0) / 1000),
      disbursed: r.reduce((s, b) => s + (b.amount_disbursed ?? 0), 0),
      pending: r.filter(isPending).length,
    };
  }).filter((d) => d.claims);
  const funnel = ["Applied", "Under Verification", "Sanctioned", "Disbursed"].map((s, i, arr) => ({
    stage: t(s),
    // Cumulative: a claim at a later stage has passed through the earlier ones.
    count: rows.filter((b) => b.status !== "Rejected" && arr.indexOf(b.status) >= i).length,
  }));
  const bySchemeAmt = SCHEMES.map((s) => ({ name: s.replace("MFMB ", ""), value: rows.filter((b) => b.scheme === s).reduce((t2, b) => t2 + b.amount_claimed, 0) }));
  const ageing = [
    { band: "0-15 days", n: 0 },
    { band: "16-30 days", n: 0 },
    { band: "31-45 days", n: 0 },
    { band: "Over 45 days", n: 0 },
  ];
  k.pending.forEach((b) => {
    const d = days(b.applied_on, TODAY);
    ageing[d <= 15 ? 0 : d <= 30 ? 1 : d <= 45 ? 2 : 3].n++;
  });
  const oldestPending = [...k.pending].sort((a, b) => a.applied_on.localeCompare(b.applied_on)).slice(0, 8);

  return (
    <div>
      <PageHeader title="Consolidated Benefit Disbursal - PMU / DPMU View" subtitle="MFMB benefit and DBT claims: money flow, processing time, pending ageing and coverage by district and scheme" icon={<Landmark size={20} />} />
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <SimulatedTag />
        <select className="input !w-auto" value={district} onChange={(e) => setDistrict(e.target.value as District | "")}><option value="">{t("All districts")}</option>{districts.map((d) => <option key={d}>{d}</option>)}</select>
        <select className="input !w-auto" value={scheme} onChange={(e) => setScheme(e.target.value as BenefitScheme | "")}><option value="">{t("All schemes")}</option>{SCHEMES.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value as BenefitStatus | "")}><option value="">{t("All statuses")}</option>{STATUSES.map((s) => <option key={s} value={s}>{t(s)}</option>)}</select>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 mb-4">
        <StatCard label="Benefit claims" value={String(rows.length)} sub={`${k.farmers} farmers`} />
        <StatCard label="Total Claimed" value={formatINR(k.claimed)} />
        <StatCard label="Total Sanctioned" value={formatINR(k.sanctioned)} />
        <StatCard label="Total Disbursed" value={formatINR(k.disbursed)} tone="good" sub={k.claimed ? `${Math.round((k.disbursed / k.claimed) * 100)}% of claimed` : undefined} />
        <StatCard label="Pending Claims" value={String(k.pending.length)} tone="warn" sub={formatINR(k.pendingAmount)} />
        <StatCard label="Approval rate" value={`${k.approval}%`} sub="Of decided claims" />
        <StatCard label="Avg. days to disburse" value={k.avgDays ? `${k.avgDays} days` : "-"} sub="Application to credit" />
        <StatCard label="Rejected" value={String(k.rejected)} tone={k.rejected ? "bad" : "neutral"} />
        <StatCard label="Women beneficiaries" value={k.farmers ? `${Math.round((k.women / k.farmers) * 100)}%` : "-"} sub={`${k.women} farmers`} />
        <StatCard label="Farmers covered" value={String(k.farmers)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
        <ChartCard title="Claim pipeline" subtitle="Claims that reached each stage (rejected excluded)" rows={funnel as unknown as Record<string, unknown>[]} filename="claim-pipeline"><ResponsiveContainer width="100%" height={230}>
            <BarChart data={funnel} layout="vertical" margin={{ left: 20 }}>
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="stage" width={110} tick={{ fontSize: 11 }} />
              <Tooltip content={<ChartTooltip />} />
              <Bar isAnimationActive={false} dataKey="count" fill="#4E2A84" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Disbursed vs pending by district" subtitle="Rs thousand" rows={byDistrict as unknown as Record<string, unknown>[]} filename="disbursed-vs-pending-by-district"><ResponsiveContainer width="100%" height={230}>
            <BarChart data={byDistrict}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="district" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar isAnimationActive={false} dataKey="disbursedK" stackId="a" name={t("Disbursed")} fill="#16A34A" />
              <Bar isAnimationActive={false} dataKey="pendingK" stackId="a" name={t("Pending Claims")} fill="#F5A623" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Claimed amount by scheme" rows={bySchemeAmt as unknown as Record<string, unknown>[]} filename="claimed-amount-by-scheme"><ResponsiveContainer width="100%" height={230}>
            <PieChart>
              <Pie data={bySchemeAmt} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} isAnimationActive={false}>
                {bySchemeAmt.map((s, i) => <Cell key={s.name} fill={COLORS[i]} />)}
              </Pie>
              <Tooltip formatter={(v: number) => formatINR(v)} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
            </PieChart>
          </ResponsiveContainer></ChartCard>
        <ChartCard title="Pending claims by age" subtitle="Days since application, as of the demo date" rows={ageing as unknown as Record<string, unknown>[]} filename="pending-claims-by-age"><ResponsiveContainer width="100%" height={230}>
            <BarChart data={ageing}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="band" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip content={<ChartTooltip />} />
              <Bar isAnimationActive={false} dataKey="n" name={t("Pending Claims")} radius={[4, 4, 0, 0]}>
                {ageing.map((a, i) => <Cell key={a.band} fill={["#16A34A", "#F5A623", "#EC6B24", "#DC2626"][i]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer></ChartCard>
      </div>

      <Card className="mb-4">
        <SectionHeader title="Oldest pending claims" subtitle="Follow up first" right={<CsvButton filename="oldest-pending-claims" rows={oldestPending.map((b) => ({ "Benefit ID": b.benefit_id, Farmer: farmerById(b.farmer_id)?.name ?? "", "Producer Group": pgById(b.pg_id)?.name ?? "", Scheme: b.scheme, Applied: b.applied_on, Claimed: b.amount_claimed, Status: b.status }))} />} />
        <Table>
          <thead><tr><Th>Benefit ID</Th><Th>Farmer</Th><Th>Producer Group</Th><Th>Scheme</Th><Th>Applied</Th><Th>Age</Th><Th>Claimed</Th><Th>Status</Th></tr></thead>
          <tbody>
            {oldestPending.map((b) => (
              <tr key={b.benefit_id}>
                <Td className="text-xs">{b.benefit_id}</Td>
                <Td className="text-xs">{farmerById(b.farmer_id)?.name ?? b.farmer_id}</Td>
                <Td className="text-xs">{pgById(b.pg_id)?.name ?? b.pg_id}</Td>
                <Td className="text-xs">{b.scheme}</Td>
                <Td className="text-xs">{formatDate(b.applied_on)}</Td>
                <Td><Badge tone={days(b.applied_on, TODAY) > 45 ? "bad" : "warn"}>{days(b.applied_on, TODAY)} days</Badge></Td>
                <Td>Rs {b.amount_claimed.toLocaleString("en-IN")}</Td>
                <Td><Badge tone={STATUS_TONE[b.status]}>{b.status}</Badge></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card>
        <SectionHeader title="By District" subtitle="Click a row to drill down into individual claims" />
        <Table>
          <thead><tr><Th>District</Th><Th>Claims</Th><Th>Farmers Covered</Th><Th>Claimed</Th><Th>Disbursed</Th><Th>Pending</Th></tr></thead>
          <tbody>
            {byDistrict.map((s) => {
              const isOpen = expanded === s.district;
              return (
                <Fragment key={s.district}>
                  <tr>
                    <Td className="font-medium">
                      <button onClick={() => setExpanded(isOpen ? null : s.district)} className="inline-flex items-center gap-1 hover:text-gt-purple">
                        {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {s.district}
                      </button>
                    </Td>
                    <Td>{s.claims}</Td>
                    <Td>{s.farmers}</Td>
                    <Td>Rs {s.claimed.toLocaleString("en-IN")}</Td>
                    <Td className="font-semibold text-good">Rs {s.disbursed.toLocaleString("en-IN")}</Td>
                    <Td>{s.pending > 0 ? <Badge tone="warn">{s.pending} pending</Badge> : <Badge tone="good">All clear</Badge>}</Td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={6} className="bg-surface px-4 py-3 border-b border-border/70">
                        <Table>
                          <thead><tr><Th>Benefit ID</Th><Th>Farmer</Th><Th>Scheme</Th><Th>Applied</Th><Th>Status</Th><Th>Disbursed On</Th><Th>Remark</Th></tr></thead>
                          <tbody>
                            {rows.filter((b) => b.district === s.district).map((b) => (
                              <tr key={b.benefit_id}>
                                <Td className="text-xs">{b.benefit_id}</Td>
                                <Td className="text-xs">{farmerById(b.farmer_id)?.name ?? b.farmer_id}</Td>
                                <Td className="text-xs">{b.scheme}</Td>
                                <Td className="text-xs">{formatDate(b.applied_on)}</Td>
                                <Td><Badge tone={STATUS_TONE[b.status]}>{b.status}</Badge></Td>
                                <Td className="text-xs">{b.disbursed_on ? formatDate(b.disbursed_on) : "-"}</Td>
                                <Td className="text-xs">{b.remark}</Td>
                              </tr>
                            ))}
                          </tbody>
                        </Table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
