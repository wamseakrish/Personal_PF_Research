// Parsers for Zerodha Console exports, ported from the Equity desk prototype.
// Pure functions: no browser or database access, so they are unit-tested.

export type Cell = string | number | boolean | Date | null | undefined;
export type Row = Cell[];

export type HoldingRow = {
  sym: string;
  isin: string;
  sector: string;
  qty: number;
  avg: number;
  ltp: number;
};

export type TradeRow = {
  /** trade date, YYYY-MM-DD */
  d: string;
  /** execution time as given */
  t: string;
  /** symbol */
  s: string;
  /** 1 buy, -1 sell */
  b: 1 | -1;
  q: number;
  p: number;
  /** '<exchange>:<trade_id>' */
  id: string;
  x: string;
};

export type Detected = { type: "holdings" | "trades"; h: string[]; i: number };

const pad = (n: number | string) => String(n).padStart(2, "0");
export const isoOf = (d: Date) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());

/** Parse a number from a cell that may hold ₹, commas or spaces. Returns 0 when blank. */
export function num(v: Cell): number {
  if (typeof v === "number") return v;
  const n = parseFloat(String(v ?? "").replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

/** RFC 4180-ish CSV reader that handles quoted fields, BOM and CRLF. Drops blank rows. */
export function csv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let f = "";
  let q = false;
  const t = text.replace(/^\ufeff/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(f);
      f = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(f);
      rows.push(row);
      row = [];
      f = "";
    } else f += c;
  }
  if (f || row.length) {
    row.push(f);
    rows.push(row);
  }
  return rows.filter((x) => x.some((v) => String(v).trim()));
}

const norm = (s: Cell) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const col = (h: string[], names: string[]) => {
  for (const n of names) {
    const i = h.indexOf(n);
    if (i >= 0) return i;
  }
  return -1;
};

/** Find the header row (Console XLSX files have a preamble) and decide the file type. */
export function detect(rows: Row[]): Detected | null {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const h = rows[i].map(norm);
    if (h.includes("trade_id") || (h.includes("trade_type") && h.includes("symbol"))) return { type: "trades", h, i };
    if ((h.includes("symbol") || h.includes("instrument") || h.includes("tradingsymbol")) && h.some((x) => /qty|quantity/.test(x)))
      return { type: "holdings", h, i };
  }
  return null;
}

/** Normalise a date cell to YYYY-MM-DD. Accepts Date, ISO, and DD-MM-YYYY. */
export function dateISO(v: Cell): string {
  if (v instanceof Date && !isNaN(v.getTime())) return isoOf(v);
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + "-" + pad(m[2]) + "-" + pad(m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return m[3] + "-" + pad(m[2]) + "-" + pad(m[1]);
  if (!s) return "";
  const d = new Date(s);
  return isNaN(d.getTime()) ? "" : isoOf(d);
}

/** Holdings export. Pledged and discrepant quantities are added to available quantity. */
export function parseHoldings(rows: Row[], d: Detected): HoldingRow[] {
  const h = d.h;
  const c = (n: string[]) => col(h, n);
  const iS = c(["symbol", "instrument", "tradingsymbol"]);
  const iI = c(["isin"]);
  const iSec = c(["sector"]);
  const iQ = c(["quantity available", "qty.", "qty", "quantity", "net qty"]);
  const iQd = c(["quantity discrepant"]);
  const iPm = c(["quantity pledged (margin)"]);
  const iPl = c(["quantity pledged (loan)"]);
  const iA = c(["average price", "avg. cost", "avg cost", "average cost", "avg. price", "avg price"]);
  const iL = c(["ltp", "last price", "previous closing price", "close price", "closing price"]);
  const out: HoldingRow[] = [];
  for (const r of rows.slice(d.i + 1)) {
    const sym = String(r[iS] ?? "").trim().toUpperCase();
    if (!sym || /^total/i.test(sym)) continue;
    let q = num(r[iQ]);
    for (const j of [iQd, iPm, iPl]) if (j >= 0) q += num(r[j]);
    if (!(q > 0)) continue;
    out.push({
      sym,
      isin: iI >= 0 ? String(r[iI] ?? "").trim() : "",
      sector: iSec >= 0 ? String(r[iSec] ?? "").trim() : "",
      qty: q,
      avg: num(r[iA]),
      ltp: iL >= 0 ? num(r[iL]) : 0,
    });
  }
  return out;
}

/** Tradebook export. Non-equity segments and blank rows are skipped and counted. */
export function parseTrades(rows: Row[], d: Detected): { rows: TradeRow[]; skipped: number } {
  const h = d.h;
  const c = (n: string[]) => col(h, n);
  const iS = c(["symbol", "tradingsymbol"]);
  const iD = c(["trade_date", "date"]);
  const iT = c(["trade_type", "type"]);
  const iQ = c(["quantity", "qty"]);
  const iP = c(["price"]);
  const iId = c(["trade_id"]);
  const iX = c(["exchange"]);
  const iSeg = c(["segment"]);
  const iTm = c(["order_execution_time", "time"]);
  const out: TradeRow[] = [];
  let skipped = 0;
  rows.slice(d.i + 1).forEach((r, n) => {
    const sym = String(r[iS] ?? "").trim().toUpperCase();
    if (!sym) return;
    const seg = iSeg >= 0 ? String(r[iSeg] ?? "") : "EQ";
    if (seg && !/^eq/i.test(seg.trim())) {
      skipped++;
      return;
    }
    const dt = dateISO(r[iD]);
    const q = num(r[iQ]);
    const p = num(r[iP]);
    if (!dt || !q) {
      skipped++;
      return;
    }
    const x = iX >= 0 ? String(r[iX] ?? "").trim() : "";
    const tmCell = iTm >= 0 ? r[iTm] : "";
    const tm = tmCell instanceof Date ? tmCell.toISOString() : String(tmCell ?? "");
    const tid = iId >= 0 ? String(r[iId] ?? "").trim() : "";
    out.push({
      d: dt,
      t: tm,
      s: sym,
      b: /^b/i.test(String(r[iT] ?? "")) ? 1 : -1,
      q,
      p,
      id: x + ":" + (tid || sym + dt + q + p + n),
      x,
    });
  });
  return { rows: out, skipped };
}

export type FifoLot = { q: number; p: number; d: string };
export type FifoResult = {
  sym: string;
  lots: FifoLot[];
  /** realised P&L, first in first out */
  real: number;
  /** sell quantity with no matching buy in the imported range */
  unmatched: number;
  first: string | null;
  last: number;
  lastD: string;
  list: TradeRow[];
  qty: number;
  avg: number;
  since: string | null;
};

/** First-in-first-out matching per symbol. Splits, bonuses and transfers are not adjusted. */
export function fifo(trades: TradeRow[]): Record<string, FifoResult> {
  const by: Record<string, FifoResult> = {};
  const st = [...trades].sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t) || b.b - a.b);
  for (const t of st) {
    const o = (by[t.s] ??= {
      sym: t.s,
      lots: [],
      real: 0,
      unmatched: 0,
      first: null,
      last: t.p,
      lastD: t.d,
      list: [],
      qty: 0,
      avg: 0,
      since: null,
    });
    o.list.push(t);
    o.last = t.p;
    o.lastD = t.d;
    if (t.b > 0) {
      o.lots.push({ q: t.q, p: t.p, d: t.d });
      o.first ??= t.d;
    } else {
      let q = t.q;
      while (q > 1e-9 && o.lots.length) {
        const l = o.lots[0];
        const m = Math.min(q, l.q);
        o.real += (t.p - l.p) * m;
        l.q -= m;
        q -= m;
        if (l.q < 1e-9) o.lots.shift();
      }
      if (q > 1e-9) o.unmatched += q;
    }
  }
  for (const o of Object.values(by)) {
    o.qty = o.lots.reduce((a, l) => a + l.q, 0);
    o.avg = o.qty ? o.lots.reduce((a, l) => a + l.q * l.p, 0) / o.qty : 0;
    o.since = o.lots[0]?.d ?? null;
  }
  return by;
}
