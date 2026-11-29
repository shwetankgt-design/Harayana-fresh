import { useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from "recharts";
import { HandCoins, CheckCircle2, Circle, XCircle } from "lucide-react";
import { Badge, Card, EmptyState, PageHeader, SectionHeader, SimulatedTag, StatCard, Table, Td, Th } from "../components/ui";
import { useRole } from "../lib/role";
import { fetchFarmerBenefitStatus, fetchPgBenefitStatus } from "../lib/adapters";
import type { BenefitRecord, BenefitStatus } from "../data/types";
import { farmerById, TODAY } from "../data/seed";
import { SCHEMES } from "../data/haryanaMaster";
import { formatDate, formatINR } from "../lib/format";
import { useLang } from "../lib/i18n";
import { ChartCard, ChartTooltip } from "../components/charts";

const STATUS_TONE: Record<BenefitStatus, "good" | "warn" | "bad" | "neutral" | "orange"> = {
  Applied: "neutral",
  "Under Verification": "orange",
  Sanctioned: "warn",
  Disbursed: "good",
  Rejected: "bad",
};
const STAGES: BenefitStatus[] = ["Applied", "Under Verification", "Sanctioned", "Disbursed"];

// Claim progress as a step tracker: each claim shows where it stands in the MFMB process.
function ClaimTracker({ b }: { b: BenefitRecord }) {
  const { t } = useLang();
  const reached = b.status === "Rejected" ? 1 : STAGES.indexOf(b.status);
  return (
    <div className="rounded-xl border border-border p-3">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
        <div className="text-sm font-semibold text-ink">{b.scheme}</div>
        <Badge tone={STATUS_TONE[b.status]}>{b.status}</Badge>
      </div>
      <div className="flex items-center gap-1 mb-2">
        {STAGES.map((s, i) => (
          <div key={s} className="flex items-center gap-1 flex-1">
            {b.status === "Rejected" && i === 1 ? <XCircle size={16} className="text-bad shrink-0" /> : i <= reached ? <CheckCircle2 size={16} className="text-good shrink-0" /> : <Circle size={14} className="text-border shrink-0" />}
            <span className={`text-[10px] ${i <= reached ? "text-ink" : "text-muted"}`}>{t(s)}</span>
            {i < STAGES.length - 1 && <div className={`flex-1 h-0.5 ${i < reached ? "bg-good" : "bg-border"}`} />}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div><span className="subtle">{t("Claimed")}</span><div className="font-semibold">Rs {b.amount_claimed.toLocaleString("en-IN")}</div></div>
        <div><span className="subtle">{t("Sanctioned")}</span><div className="font-semibold">{b.amount_sanctioned ? `Rs ${b.amount_sanctioned.toLocaleString("en-IN")}` : "-"}</div></div>
        <div><span className="subtle">{t("Disbursed")}</span><div className="font-semibold text-good">{b.amount_disbursed ? `Rs ${b.amount_disbursed.toLocaleString("en-IN")}` : "-"}</div></div>
      </div>
      <p className="text-[11px] text-muted mt-2">{t("Applied")} {formatDate(b.applied_on)}{b.disbursed_on ? ` · credited ${formatDate(b.disbursed_on)}` : ""} · {b.mfmb_reference} · {b.remark}</p>
    </div>
  );
}

export default function BenefitsModule() {
  const { role } = useRole();
  const { t } = useLang();
  const isPgManager = role.id === "pg_manager";

  const records = useMemo<BenefitRecord[]>(() => {
    if (isPgManager) return fetchPgBenefitStatus(role.scopedPgId ?? "PG-001");
    return fetchFarmerBenefitStatus(role.scopedFarmerId ?? "HRF-00001");
  }, [role, isPgManager]);

  const claimed = records.reduce((s, r) => s + r.amount_claimed, 0);
  const sanctioned = records.reduce((s, r) => s + (r.amount_sanctioned ?? 0), 0);
  const disbursed = records.reduce((s, r) => s + (r.amount_disbursed ?? 0), 0);
  const pending = records.filter((r) => r.status === "Applied" || r.status === "Under Verification");
  const members = new Set(records.map((r) => r.farmer_id));
  const statusChart = (["Applied", "Under Verification", "Sanctioned", "Disbursed", "Rejected"] as BenefitStatus[]).map((s) => ({ status: t(s), n: records.filter((r) => r.status === s).length }));
  const avgWait = pending.length ? Math.round(pending.reduce((s, r) => s + (TODAY.getTime() - new Date(r.applied_on).getTime()) / 86400000, 0) / pending.length) : 0;

  return (
    <div>
      <PageHeader
        title={isPgManager ? "Member Benefit / DBT Status" : "My Benefit / DBT Status"}
        subtitle="Direct Benefit Transfer linkage via MFMB (Meri Fasal Mera Byora)"
        icon={<HandCoins size={20} />}
      />
      <div className="mb-4"><SimulatedTag /></div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        <StatCard label="Benefit claims" value={String(records.length)} sub={isPgManager ? `${members.size} members` : undefined} />
        <StatCard label="Total Claimed" value={formatINR(claimed)} />
        <StatCard label="Total Sanctioned" value={formatINR(sanctioned)} />
        <StatCard label="Total Disbursed" value={formatINR(disbursed)} tone="good" sub={claimed ? `${Math.round((disbursed / claimed) * 100)}% of claimed` : undefined} />
        <StatCard label="Pending Claims" value={String(pending.length)} tone={pending.length ? "warn" : "neutral"} sub={pending.length ? `avg. ${avgWait} days waiting` : undefined} />
      </div>

      {records.length === 0 ? (
        <Card>
          <EmptyState icon={<HandCoins size={22} />} title="No claims yet" body="Claims linked to marketplace orders or scheme enrolment will appear here with live status from MFMB." />
          <div className="mt-2">
            <SectionHeader title="Schemes you may be eligible for" />
            <div className="flex flex-wrap gap-1.5">{SCHEMES.map((s) => <Badge key={s}>{s}</Badge>)}</div>
          </div>
        </Card>
      ) : isPgManager ? (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
            <ChartCard title="Claims by status" rows={statusChart as unknown as Record<string, unknown>[]} filename="claims-by-status"><ResponsiveContainer width="100%" height={220}>
                <BarChart data={statusChart} layout="vertical" margin={{ left: 20 }}>
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="status" width={100} tick={{ fontSize: 10 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar isAnimationActive={false} dataKey="n" radius={[0, 4, 4, 0]}>
                    {statusChart.map((s, i) => <Cell key={s.status} fill={["#6B6478", "#EC6B24", "#D97706", "#16A34A", "#DC2626"][i]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer></ChartCard>
            <Card className="lg:col-span-2">
              <SectionHeader title="Members to follow up" subtitle="Pending claims, oldest first" />
              {pending.length === 0 ? (
                <p className="subtle">No pending claims.</p>
              ) : (
                <Table>
                  <thead><tr><Th>Farmer</Th><Th>Scheme</Th><Th>Applied</Th><Th>Claimed</Th><Th>Status</Th></tr></thead>
                  <tbody>
                    {[...pending].sort((a, b) => a.applied_on.localeCompare(b.applied_on)).map((r) => (
                      <tr key={r.benefit_id}>
                        <Td className="text-xs font-medium">{farmerById(r.farmer_id)?.name ?? r.farmer_id}</Td>
                        <Td className="text-xs">{r.scheme}</Td>
                        <Td className="text-xs">{formatDate(r.applied_on)}</Td>
                        <Td>Rs {r.amount_claimed.toLocaleString("en-IN")}</Td>
                        <Td><Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge></Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
          <Card>
            <SectionHeader title="All member claims" />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {records.map((r) => (
                <div key={r.benefit_id}>
                  <div className="text-xs font-semibold text-gt-purple mb-1">{farmerById(r.farmer_id)?.name ?? r.farmer_id}</div>
                  <ClaimTracker b={r} />
                </div>
              ))}
            </div>
          </Card>
        </>
      ) : (
        <Card>
          <SectionHeader title="Your claims" subtitle="Where each claim stands in the MFMB process" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">{records.map((r) => <ClaimTracker key={r.benefit_id} b={r} />)}</div>
        </Card>
      )}
    </div>
  );
}
