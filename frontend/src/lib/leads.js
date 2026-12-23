/** Helpers for lead records returned by GET /api/leads/. */

export function field(lead, name) {
  const value = lead?.[name];
  return value == null ? "" : String(value).trim();
}

export function initials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function classifyStatus(status) {
  const s = String(status || "").trim().toLowerCase();
  if (!s) return "open";
  if (/\blost\b/.test(s) || s.includes("closed lost") || s.includes("closed-lost")) return "lost";
  if (s.includes("won") || s === "converted") return "won";
  if (s.includes("qualif")) return "qualified";
  return "open";
}

export function parseDate(value) {
  const text = String(value || "").trim();
  if (!text) return null;
  const iso = new Date(text);
  if (!Number.isNaN(iso.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(text)) return iso;
  const match = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (match) {
    const local = new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
    if (!Number.isNaN(local.getTime())) return local;
  }
  if (!Number.isNaN(iso.getTime())) return iso;
  return null;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function formatDate(value) {
  const date = value instanceof Date ? value : parseDate(value);
  if (!date) return value ? String(value) : "—";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(value) {
  const date = parseDate(value);
  if (!date) return value ? String(value) : "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function moneyNumber(value) {
  const raw = String(value ?? "").trim().replace(/[₹$€,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(raw)) return 0;
  return Number(raw);
}

export function formatMoney(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "—";
  const cleaned = raw.replace(/[₹$€,\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return raw;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(cleaned));
}

export function formatPercent(value) {
  if (value == null || Number.isNaN(value)) return "—";
  return `${value.toFixed(1)}%`;
}

export function isPendingFollowUp(lead, today = new Date()) {
  const bucket = classifyStatus(field(lead, "Lead Status"));
  if (bucket === "won" || bucket === "lost") return false;
  const due = parseDate(field(lead, "Next Follow-up Date"));
  if (!due) return false;
  return startOfDay(due).getTime() <= startOfDay(today).getTime();
}

export function followUpTiming(lead, today = new Date()) {
  const bucket = classifyStatus(field(lead, "Lead Status"));
  const due = parseDate(field(lead, "Next Follow-up Date"));
  if (bucket === "won" || bucket === "lost") return "closed";
  if (!due) return "none";
  return startOfDay(due).getTime() < startOfDay(today).getTime()
    ? "overdue"
    : startOfDay(due).getTime() === startOfDay(today).getTime()
      ? "today"
      : "upcoming";
}

export function countFollowUpBuckets(leads) {
  const counts = { all: 0, overdue: 0, today: 0, upcoming: 0, none: 0 };
  for (const lead of leads || []) {
    const timing = followUpTiming(lead);
    if (timing === "overdue" || timing === "today" || timing === "upcoming") {
      counts.all += 1;
      counts[timing] += 1;
    } else if (timing === "none") {
      counts.none += 1;
    }
  }
  return counts;
}

export function salespersonName(id, users, me) {
  if (!id) return "Unassigned";
  if (me && id === me.id) return me.name;
  const user = (users || []).find((item) => item.id === id);
  return user?.name || id;
}

export function computeKpis(leads) {
  const counts = { open: 0, qualified: 0, won: 0, lost: 0 };
  for (const lead of leads) counts[classifyStatus(field(lead, "Lead Status"))] += 1;
  const total = leads.length;
  return {
    total,
    ...counts,
    pending: leads.filter((lead) => isPendingFollowUp(lead)).length,
    conversion: total ? (counts.won / total) * 100 : null,
  };
}

export function stageValueTotals(leads) {
  const sums = { open: 0, qualified: 0, won: 0, lost: 0 };
  for (const lead of leads || []) {
    const bucket = classifyStatus(field(lead, "Lead Status"));
    sums[bucket] += moneyNumber(field(lead, "Quotation Amount"));
  }
  return sums;
}

export function pipelineValueSummary(leads) {
  const sums = stageValueTotals(leads);
  return {
    ...sums,
    activeValue: sums.open + sums.qualified,
    totalValue: sums.open + sums.qualified + sums.won + sums.lost,
  };
}

export function pipelineGroups(leads) {
  const groups = { open: [], qualified: [], won: [], lost: [] };
  for (const lead of leads) groups[classifyStatus(field(lead, "Lead Status"))].push(lead);
  return groups;
}

export function bucketOverview(leads) {
  const kpis = computeKpis(leads);
  return [
    { label: "Open", value: kpis.open },
    { label: "Qualified", value: kpis.qualified },
    { label: "Won", value: kpis.won },
    { label: "Lost", value: kpis.lost },
  ];
}

export function statusDistribution(leads) {
  const map = new Map();
  for (const lead of leads) {
    const label = field(lead, "Lead Status") || "No status";
    map.set(label, (map.get(label) || 0) + 1);
  }
  return [...map.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

export function salesPerformance(leads, users, me, isAdmin) {
  if (isAdmin) {
    const map = new Map();
    for (const lead of leads) {
      const id = field(lead, "Assigned Salesperson");
      const key = id || "__none";
      const row = map.get(key) || {
        label: salespersonName(id, users, me),
        won: 0,
        total: 0,
      };
      row.total += 1;
      if (classifyStatus(field(lead, "Lead Status")) === "won") row.won += 1;
      map.set(key, row);
    }
    const rows = [...map.values()].sort((a, b) => b.won - a.won || b.total - a.total);
    const useWon = rows.some((row) => row.won > 0);
    return {
      subtitle: useWon
        ? "Won deals grouped by assigned salesperson."
        : "No won deals yet. Showing assigned lead count per salesperson.",
      data: rows.map((row) => ({ label: row.label, value: useWon ? row.won : row.total })),
    };
  }
  const rows = bucketOverview(leads);
  return {
    subtitle: "Your assigned leads grouped by pipeline stage.",
    data: rows,
  };
}

export function monthlyTrend(leads) {
  const map = new Map();
  let undated = 0;
  for (const lead of leads) {
    const date = parseDate(field(lead, "Created At"));
    if (!date) {
      undated += 1;
      continue;
    }
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const row = map.get(key) || {
      key,
      label: date.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }),
      total: 0,
      won: 0,
    };
    row.total += 1;
    if (classifyStatus(field(lead, "Lead Status")) === "won") row.won += 1;
    map.set(key, row);
  }
  return {
    points: [...map.values()].sort((a, b) => a.key.localeCompare(b.key)),
    undated,
  };
}

export function salespersonBars(leads, users, me) {
  const people = new Map();
  for (const user of users || []) {
    if (user.role === "Salesperson") {
      people.set(user.id, { label: user.name, won: 0, total: 0 });
    }
  }
  for (const lead of leads) {
    const id = field(lead, "Assigned Salesperson");
    if (!id) continue;
    const row = people.get(id) || { label: salespersonName(id, users, me), won: 0, total: 0 };
    row.total += 1;
    if (classifyStatus(field(lead, "Lead Status")) === "won") row.won += 1;
    people.set(id, row);
  }
  return [...people.values()]
    .map((row) => ({
      label: row.label,
      value: row.total ? Math.round((row.won / row.total) * 1000) / 10 : 0,
      hint: `${row.won} won of ${row.total}`,
    }))
    .sort((a, b) => b.value - a.value || b.hint.localeCompare(a.hint));
}

export function recentLeads(leads, limit = 6) {
  return [...leads]
    .sort((a, b) => {
      const left = parseDate(field(a, "Updated At"))?.getTime() || 0;
      const right = parseDate(field(b, "Updated At"))?.getTime() || 0;
      return right - left;
    })
    .slice(0, limit);
}

export function personPerformance(userId, leads) {
  const mine = leads.filter((lead) => field(lead, "Assigned Salesperson") === userId);
  const won = mine.filter((lead) => classifyStatus(field(lead, "Lead Status")) === "won").length;
  return {
    assigned: mine.length,
    won,
    conversion: mine.length ? (won / mine.length) * 100 : null,
  };
}

const CSV_COLUMNS = [
  ["Lead ID", "Lead ID"],
  ["Company Name", "Company Name"],
  ["Contact Person", "Contact Person"],
  ["Email", "Email"],
  ["Phone", "Phone"],
  ["Location", "Location"],
  ["Machine Model", "Machine Model"],
  ["Quotation Amount", "Quotation Amount"],
  ["Lead Status", "Lead Status"],
  ["Assigned Salesperson", "Assigned Salesperson"],
  ["Latest Customer Reply", "Latest Customer Reply"],
  ["Next Action", "Next Action"],
  ["Next Follow-up Date", "Next Follow-up Date"],
  ["Updated At", "Updated At"],
];

function csvCell(value) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function leadsToCsv(leads, users, me) {
  const header = [...CSV_COLUMNS.map(([label]) => label), "Salesperson name"];
  const lines = [header.join(",")];
  for (const lead of leads) {
    const cells = CSV_COLUMNS.map(([, key]) => csvCell(field(lead, key)));
    cells.push(csvCell(salespersonName(field(lead, "Assigned Salesperson"), users, me)));
    lines.push(cells.join(","));
  }
  return `\uFEFF${lines.join("\n")}`;
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
