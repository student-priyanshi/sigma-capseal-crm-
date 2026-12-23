import { useState } from "react";

const COLORS = ["#0F766E", "#0B1F3A", "#0891B2", "#64748B", "#0D9488", "#1D4E89", "#475569", "#334155"];

function short(label, length = 14) {
  const text = String(label ?? "");
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

export function ChartCard({ title, subtitle, action, children }) {
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-display text-base font-bold text-navy-900">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs leading-5 text-slate-500">{subtitle}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function BarChart({ data }) {
  const [hovered, setHovered] = useState(null);
  const total = data.reduce((sum, item) => sum + item.value, 0);
  const max = Math.max(...data.map((item) => item.value), 1);
  const width = 640;
  const height = 250;
  const pad = { top: 24, right: 14, bottom: 44, left: 38 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const gap = Math.min(24, Math.max(10, innerW / Math.max(data.length * 3, 1)));
  const barW = data.length ? Math.max(14, (innerW - gap * (data.length - 1)) / data.length) : 0;

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-60 w-full select-none" role="img">
        {[0, 0.25, 0.5, 0.75, 1].map((step) => {
          const y = pad.top + innerH - innerH * step;
          return (
            <g key={step}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#f1f5f9" strokeDasharray={step === 0 ? undefined : "4 4"} />
              {step === 0 || step === 0.5 || step === 1 ? (
                <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[11px] tabular-nums">
                  {Math.round(max * step)}
                </text>
              ) : null}
            </g>
          );
        })}
        <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerH} y2={pad.top + innerH} stroke="#e2e8f0" />
        {data.map((item, index) => {
          const h = (item.value / max) * innerH;
          const x = pad.left + index * (barW + gap);
          const y = pad.top + innerH - h;
          const isHovered = hovered === index;
          const color = COLORS[index % COLORS.length];
          return (
            <g
              key={item.label}
              className="cursor-pointer"
              onMouseEnter={() => setHovered(index)}
              onMouseLeave={() => setHovered(null)}
            >
              <rect
                x={x}
                y={pad.top}
                width={barW}
                height={innerH}
                rx="6"
                fill={isHovered ? "#f8fafc" : "transparent"}
              />
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(h, item.value ? 3 : 0)}
                rx="6"
                fill={color}
                opacity={hovered === null || isHovered ? 1 : 0.45}
                className="transition-opacity duration-150"
              />
              {item.value > 0 && (
                <text
                  x={x + barW / 2}
                  y={Math.max(y - 6, 12)}
                  textAnchor="middle"
                  className={`text-[11px] font-semibold tabular-nums ${isHovered ? "fill-navy-900" : "fill-slate-500"}`}
                >
                  {item.value}
                </text>
              )}
              <text x={x + barW / 2} y={height - 16} textAnchor="middle" className="fill-slate-600 text-[11px] font-medium">
                {short(item.label, 12)}
              </text>
              <title>{`${item.label}: ${item.value}`}</title>
            </g>
          );
        })}
      </svg>
      {hovered !== null && data[hovered] && (
        <div className="mt-1 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-600 ring-1 ring-slate-200/80">
          <span className="font-semibold text-navy-900">{data[hovered].label}</span>
          <span className="tabular-nums">
            {data[hovered].value} {total > 0 ? `(${((data[hovered].value / total) * 100).toFixed(1)}%)` : ""}
          </span>
        </div>
      )}
    </div>
  );
}

export function HorizontalBarChart({ data, suffix = "" }) {
  const max = Math.max(...data.map((item) => item.value), 1);
  return (
    <ul className="space-y-3.5">
      {data.map((item, index) => (
        <li key={item.label} className="group">
          <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
            <span className="truncate font-semibold text-navy-900">{item.label}</span>
            <span className="shrink-0 text-xs font-semibold text-slate-600 tabular-nums">
              {item.value}
              {suffix}
              {item.hint ? <span className="ml-1.5 font-normal text-slate-400">({item.hint})</span> : null}
            </span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${Math.max((item.value / max) * 100, item.value ? 3 : 0)}%`,
                background: COLORS[index % COLORS.length],
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function DonutChart({ data }) {
  const [hovered, setHovered] = useState(null);
  const sum = data.reduce((acc, item) => acc + item.value, 0);
  const total = sum || 1;
  const radius = 58;
  const circ = 2 * Math.PI * radius;
  let offset = 0;

  const activeItem = hovered !== null ? data[hovered] : null;

  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row">
      <svg viewBox="0 0 160 160" className="h-44 w-44 shrink-0 select-none" role="img">
        <circle cx="80" cy="80" r={radius} fill="none" stroke="#f1f5f9" strokeWidth="18" />
        {data.map((item, index) => {
          const length = (item.value / total) * circ;
          const dash = `${length} ${circ - length}`;
          const isHovered = hovered === index;
          const segment = (
            <circle
              key={item.label}
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke={COLORS[index % COLORS.length]}
              strokeWidth={isHovered ? "21" : "18"}
              strokeDasharray={dash}
              strokeDashoffset={-offset}
              strokeLinecap="butt"
              transform="rotate(-90 80 80)"
              opacity={hovered === null || isHovered ? 1 : 0.45}
              className="cursor-pointer transition-all duration-150"
              onMouseEnter={() => setHovered(index)}
              onMouseLeave={() => setHovered(null)}
            >
              <title>{`${item.label}: ${item.value}`}</title>
            </circle>
          );
          offset += length;
          return segment;
        })}
        <text x="80" y="75" textAnchor="middle" className="fill-navy-900 text-xl font-bold tabular-nums">
          {activeItem ? activeItem.value : sum}
        </text>
        <text x="80" y="94" textAnchor="middle" className="fill-slate-400 text-[11px] font-medium">
          {activeItem ? short(activeItem.label, 12) : "total leads"}
        </text>
      </svg>
      <ul className="w-full space-y-2">
        {data.map((item, index) => {
          const pct = sum > 0 ? ((item.value / sum) * 100).toFixed(0) : "0";
          const isHovered = hovered === index;
          return (
            <li
              key={item.label}
              onMouseEnter={() => setHovered(index)}
              onMouseLeave={() => setHovered(null)}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-sm transition ${
                isHovered ? "bg-slate-50" : ""
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLORS[index % COLORS.length] }} />
                <span className="truncate font-medium text-slate-700">{item.label}</span>
              </span>
              <span className="shrink-0 font-semibold text-navy-900 tabular-nums">
                {item.value} <span className="text-xs font-normal text-slate-400">({pct}%)</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function LineChart({ points }) {
  const [hovered, setHovered] = useState(null);
  const width = 640;
  const height = 250;
  const pad = { top: 20, right: 18, bottom: 38, left: 38 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(...points.flatMap((point) => [point.total, point.won]), 1);
  const step = points.length > 1 ? innerW / (points.length - 1) : 0;

  function coordX(index) {
    return pad.left + (points.length === 1 ? innerW / 2 : index * step);
  }

  function coordY(val) {
    return pad.top + innerH - (val / max) * innerH;
  }

  function path(key) {
    return points
      .map((point, index) => `${index === 0 ? "M" : "L"} ${coordX(index)} ${coordY(point[key])}`)
      .join(" ");
  }

  const areaTotal = points.length
    ? `${path("total")} L ${coordX(points.length - 1)} ${pad.top + innerH} L ${coordX(0)} ${pad.top + innerH} Z`
    : "";

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-60 w-full select-none" role="img">
        <defs>
          <linearGradient id="sigmaTrendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0B1F3A" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#0B1F3A" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((mark) => {
          const y = pad.top + innerH - innerH * mark;
          return (
            <g key={mark}>
              <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#f1f5f9" strokeDasharray={mark === 0 ? undefined : "4 4"} />
              <text x={pad.left - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[11px] tabular-nums">
                {Math.round(max * mark)}
              </text>
            </g>
          );
        })}
        <line x1={pad.left} x2={width - pad.right} y1={pad.top + innerH} y2={pad.top + innerH} stroke="#e2e8f0" />
        {points.length > 1 && <path d={areaTotal} fill="url(#sigmaTrendFill)" />}
        <path d={path("total")} fill="none" stroke="#0B1F3A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <path d={path("won")} fill="none" stroke="#0F766E" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

        {points.map((point, index) => {
          const x = coordX(index);
          const isHovered = hovered === index;
          return (
            <g
              key={point.key}
              className="cursor-pointer"
              onMouseEnter={() => setHovered(index)}
              onMouseLeave={() => setHovered(null)}
            >
              {isHovered && <line x1={x} x2={x} y1={pad.top} y2={pad.top + innerH} stroke="#cbd5e1" strokeDasharray="3 3" />}
              <circle cx={x} cy={coordY(point.total)} r={isHovered ? "5.5" : "3.5"} fill="#0B1F3A" stroke="#fff" strokeWidth="1.5" />
              <circle cx={x} cy={coordY(point.won)} r={isHovered ? "5.5" : "3.5"} fill="#0F766E" stroke="#fff" strokeWidth="1.5" />
              <rect x={x - 18} y={pad.top} width="36" height={innerH + 24} fill="transparent" />
              <text x={x} y={height - 12} textAnchor="middle" className={`text-[11px] ${isHovered ? "fill-navy-900 font-semibold" : "fill-slate-500"}`}>
                {point.label}
              </text>
              <title>{`${point.label}: ${point.total} created, ${point.won} won`}</title>
            </g>
          );
        })}
      </svg>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="h-2.5 w-2.5 rounded-full bg-navy-900" /> Leads Created
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
            <span className="h-2.5 w-2.5 rounded-full bg-teal-700" /> Won Deals
          </span>
        </div>
        {hovered !== null && points[hovered] && (
          <span className="rounded-md bg-slate-50 px-2.5 py-1 font-medium text-navy-900 ring-1 ring-slate-200/80 tabular-nums">
            {points[hovered].label}: {points[hovered].total} created · {points[hovered].won} won
          </span>
        )}
      </div>
    </div>
  );
}
