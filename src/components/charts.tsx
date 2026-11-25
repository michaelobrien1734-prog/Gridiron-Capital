"use client";

/**
 * Small single-series SVG charts with hover tooltips.
 * Single series => no legend; the card title names the series.
 * Color: the player's team color (passed in), validated >= 3:1 against the dark chart surface;
 * defaults to series-1 blue. Text uses text tokens, never the series color.
 */
import { useState } from "react";

const DEFAULT_SERIES = "#3987e5";
const GRID = "#27272a";
const AXIS_TEXT = "#a1a1aa";

/** Named formats (functions can't be passed from server components to client charts). */
export type ValueFormat = "fixed1" | "int" | "rank";
const FORMATS: Record<ValueFormat, (v: number) => string> = {
  fixed1: (v) => v.toFixed(1),
  int: (v) => Math.round(v).toLocaleString(),
  rank: (v) => `#${Math.round(v)}`,
};

const W = 560;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 40 };
const innerW = W - PAD.left - PAD.right;
const innerH = H - PAD.top - PAD.bottom;

function niceTicks(min: number, max: number, count = 4): number[] {
  if (max <= min) return [min];
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.ceil(min / step) * step;
  const out: number[] = [];
  for (let v = start; v <= max + 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}

function Tooltip({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  const left = `${(x / W) * 100}%`;
  const top = `${(y / H) * 100}%`;
  return (
    <div
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 shadow-lg"
      style={{ left, top, marginTop: -8 }}
    >
      {children}
    </div>
  );
}

function Frame({ ticks, y, children, label }: { ticks: number[]; y: (v: number) => number; children: React.ReactNode; label: string }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
          <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill={AXIS_TEXT}>
            {t}
          </text>
        </g>
      ))}
      {children}
    </svg>
  );
}

/** Vertical bars, e.g. fantasy points per game by season. */
export function BarChart({ data, label, format: fmt = "fixed1", color: SERIES = DEFAULT_SERIES }: {
  data: { label: string; value: number }[];
  label: string;
  format?: ValueFormat;
  /** Series color, e.g. the player's team color. */
  color?: string;
}) {
  const format = FORMATS[fmt];
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return <p className="text-sm text-zinc-500">No data.</p>;
  const max = Math.max(...data.map((d) => d.value)) * 1.1 || 1;
  const ticks = niceTicks(0, max);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const slot = innerW / data.length;
  const barW = Math.min(36, slot * 0.5);

  return (
    <div className="relative">
      <Frame ticks={ticks} y={y} label={label}>
        {data.map((d, i) => {
          const cx = PAD.left + slot * (i + 0.5);
          const top = y(d.value);
          const h = Math.max(0, PAD.top + innerH - top);
          const r = Math.min(4, h);
          // Rounded data-end (top), square baseline.
          const path = `M${cx - barW / 2},${PAD.top + innerH} V${top + r} Q${cx - barW / 2},${top} ${cx - barW / 2 + r},${top} H${cx + barW / 2 - r} Q${cx + barW / 2},${top} ${cx + barW / 2},${top + r} V${PAD.top + innerH} Z`;
          return (
            <g key={d.label}>
              <path d={path} fill={SERIES} opacity={hover == null || hover === i ? 1 : 0.55} />
              <text x={cx} y={H - 8} textAnchor="middle" fontSize={11} fill={AXIS_TEXT}>{d.label}</text>
              {/* hit target larger than the mark */}
              <rect x={cx - slot / 2} y={PAD.top} width={slot} height={innerH} fill="transparent"
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
            </g>
          );
        })}
        {/* direct label on the latest bar only */}
        <text x={PAD.left + slot * (data.length - 0.5)} y={y(data[data.length - 1].value) - 6} textAnchor="middle" fontSize={11} fill="#f4f4f5">
          {format(data[data.length - 1].value)}
        </text>
      </Frame>
      {hover != null && (
        <Tooltip x={PAD.left + slot * (hover + 0.5)} y={y(data[hover].value)}>
          <span className="text-zinc-400">{data[hover].label}</span> <span className="font-semibold">{format(data[hover].value)}</span>
        </Tooltip>
      )}
    </div>
  );
}

/** Line with an optional low/high band, e.g. Y1–Y5 projection. */
export function LineBandChart({ data, label, invert = false, format: fmt = "fixed1", showBand = true, color: SERIES = DEFAULT_SERIES }: {
  data: { label: string; mid: number; low?: number; high?: number }[];
  label: string;
  /** Series color, e.g. the player's team color. */
  color?: string;
  invert?: boolean; // ranks: 1 at the top
  format?: ValueFormat;
  showBand?: boolean;
}) {
  const format = FORMATS[fmt];
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return <p className="text-sm text-zinc-500">No data.</p>;
  const values = data.flatMap((d) => [d.mid, d.low ?? d.mid, d.high ?? d.mid]);
  let min = Math.min(...values);
  let max = Math.max(...values);
  const pad = (max - min) * 0.15 || Math.max(1, max * 0.1);
  min = invert ? Math.max(1, min - pad) : Math.max(0, min - pad);
  max = max + pad;
  const ticks = niceTicks(min, max);
  const y = (v: number) => {
    const t = (v - min) / (max - min);
    return invert ? PAD.top + t * innerH : PAD.top + innerH - t * innerH;
  };
  const step = data.length > 1 ? innerW / (data.length - 1) : 0;
  const x = (i: number) => (data.length > 1 ? PAD.left + i * step : PAD.left + innerW / 2);

  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d.mid)}`).join(" ");
  const band =
    showBand && data.every((d) => d.low != null && d.high != null)
      ? data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d.high!)}`).join(" ") +
        " " +
        [...data].reverse().map((d, j) => `L${x(data.length - 1 - j)},${y(d.low!)}`).join(" ") +
        " Z"
      : null;

  return (
    <div className="relative">
      <Frame ticks={ticks} y={y} label={label}>
        {band && <path d={band} fill={SERIES} opacity={0.18} />}
        <path d={line} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" />
        {data.map((d, i) => (
          <g key={d.label}>
            {/* 2px surface ring on the marker */}
            <circle cx={x(i)} cy={y(d.mid)} r={hover === i ? 5 : 4} fill={SERIES} stroke="#09090b" strokeWidth={2} />
            {(data.length <= 8 || i % Math.ceil(data.length / 8) === 0) && (
              <text x={x(i)} y={H - 8} fontSize={11} fill={AXIS_TEXT}
                textAnchor={data.length > 1 && i === 0 ? "start" : data.length > 1 && i === data.length - 1 ? "end" : "middle"}>
                {d.label}
              </text>
            )}
          </g>
        ))}
        {hover != null && (
          <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} stroke={AXIS_TEXT} strokeWidth={1} strokeDasharray="3 3" />
        )}
        {/* full-height hit columns for the crosshair */}
        {data.map((d, i) => (
          <rect key={`hit-${d.label}`} x={x(i) - (step || innerW) / 2} y={PAD.top} width={step || innerW} height={innerH}
            fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
      </Frame>
      {hover != null && (
        <Tooltip x={x(hover)} y={y(data[hover].mid)}>
          <div className="text-zinc-400">{data[hover].label}</div>
          <div className="font-semibold">{format(data[hover].mid)}</div>
          {data[hover].low != null && showBand && (
            <div className="text-zinc-400">range {format(data[hover].low!)}–{format(data[hover].high!)}</div>
          )}
        </Tooltip>
      )}
    </div>
  );
}
