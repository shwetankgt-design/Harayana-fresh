import { useState, type ReactNode } from "react";
import { Download, Info } from "lucide-react";
import { Card } from "./ui";
import { useLang } from "../lib/i18n";

// Shared enterprise chart parts: a framed chart card with data download, one tooltip style,
// a sparkline, a trend delta and a pager for long tables.

export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (rows.length === 0) return;
  const heads = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [heads.join(","), ...rows.map((r) => heads.map((h) => esc(r[h])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ChartCard({
  title,
  subtitle,
  rows,
  filename,
  hint,
  right,
  className = "",
  children,
}: {
  title: string;
  subtitle?: string;
  rows?: Record<string, unknown>[];
  filename?: string;
  hint?: string; // how the numbers are defined
  right?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useLang();
  return (
    <Card className={`!p-0 overflow-hidden ${className}`}>
      <div className="flex items-start justify-between gap-3 px-4 sm:px-5 pt-4 pb-2">
        <div className="min-w-0">
          <h3 className="section-title text-sm flex items-center gap-1.5">
            {t(title)}
            {hint && (
              <span title={hint} className="text-muted cursor-help" aria-label={hint}>
                <Info size={13} />
              </span>
            )}
          </h3>
          {subtitle && <p className="subtle mt-0.5">{t(subtitle)}</p>}
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
        {right}
        {rows && rows.length > 0 && (
          <button
            type="button"
            className="no-print shrink-0 inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted hover:text-gt-purple hover:border-gt-purple/40"
            onClick={() => downloadCsv(filename ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "-"), rows)}
            title="Download the data behind this chart"
          >
            <Download size={12} /> CSV
          </button>
        )}
        </div>
      </div>
      <div className="px-3 sm:px-4 pb-4">{children}</div>
    </Card>
  );
}

interface TipPayload {
  name?: string;
  dataKey?: string;
  value?: number | string;
  color?: string;
  fill?: string;
  payload?: Record<string, unknown>;
}

export function ChartTooltip({ active, payload, label, unit = "" }: { active?: boolean; payload?: TipPayload[]; label?: string | number; unit?: string }) {
  if (!active || !payload || payload.length === 0) return null;
  const head = label ?? (payload[0].payload?.name as string | undefined) ?? (payload[0].payload?.crop as string | undefined);
  return (
    <div className="rounded-lg bg-ink/95 text-white shadow-cardhover px-3 py-2 text-xs max-w-[240px]">
      {head !== undefined && <div className="font-semibold mb-1">{head}</div>}
      <div className="space-y-0.5">
        {payload.map((p, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-white/80">
              <span className="w-2 h-2 rounded-full" style={{ background: p.color ?? p.fill }} />
              {p.name ?? p.dataKey}
            </span>
            <span className="font-semibold tabular-nums">{typeof p.value === "number" ? p.value.toLocaleString("en-IN") : p.value}{unit}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Sparkline({ data, color = "#4E2A84", width = 88, height = 28 }: { data: number[]; color?: string; width?: number; height?: number }) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * width},${height - 3 - ((v - min) / span) * (height - 6)}`);
  const last = pts[pts.length - 1].split(",");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Trend" className="shrink-0">
      <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.2" fill={color} />
    </svg>
  );
}

export function Delta({ value, goodWhen = "up", suffix = "%" }: { value: number; goodWhen?: "up" | "down"; suffix?: string }) {
  if (!Number.isFinite(value) || value === 0) return <span className="text-xs text-muted font-semibold">no change</span>;
  const up = value > 0;
  const good = goodWhen === "up" ? up : !up;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${good ? "text-good" : "text-bad"}`}>
      {up ? "▲" : "▼"} {Math.abs(value).toLocaleString("en-IN", { maximumFractionDigits: 1 })}{suffix}
    </span>
  );
}

// Client-side paging for long tables.
export function usePaged<T>(rows: T[], pageSize = 25) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safe = Math.min(page, pages - 1);
  return { rows: rows.slice(safe * pageSize, safe * pageSize + pageSize), page: safe, pages, total: rows.length, pageSize, setPage };
}

export function Pager({ page, pages, total, pageSize, setPage }: { page: number; pages: number; total: number; pageSize: number; setPage: (p: number) => void }) {
  if (total <= pageSize) return null;
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <div className="no-print flex items-center justify-between flex-wrap gap-2 mt-3 text-xs text-muted">
      <span>Showing {from}-{to} of {total.toLocaleString("en-IN")}</span>
      <div className="flex items-center gap-1">
        <button className="rounded-md border border-border px-2.5 py-1 hover:border-gt-purple/40 disabled:opacity-40" disabled={page === 0} onClick={() => setPage(0)}>First</button>
        <button className="rounded-md border border-border px-2.5 py-1 hover:border-gt-purple/40 disabled:opacity-40" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <span className="px-2 font-semibold text-ink">Page {page + 1} of {pages}</span>
        <button className="rounded-md border border-border px-2.5 py-1 hover:border-gt-purple/40 disabled:opacity-40" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button>
        <button className="rounded-md border border-border px-2.5 py-1 hover:border-gt-purple/40 disabled:opacity-40" disabled={page >= pages - 1} onClick={() => setPage(pages - 1)}>Last</button>
      </div>
    </div>
  );
}

// Small "CSV" button for table and chart headers.
export function CsvButton({ filename, rows }: { filename: string; rows: Record<string, unknown>[] }) {
  if (rows.length === 0) return null;
  return (
    <button
      type="button"
      className="no-print shrink-0 inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted hover:text-gt-purple hover:border-gt-purple/40"
      onClick={() => downloadCsv(filename, rows)}
      title="Download this data as CSV"
    >
      <Download size={12} /> CSV
    </button>
  );
}
