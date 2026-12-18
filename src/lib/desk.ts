"use client";
// Data access for the browser. Every call goes through row-level security,
// so it only works for the owner after 2-factor login.
import { supabase } from "./supabase/client";
import type { HoldingRow, TradeRow } from "./zerodha/parse";
import type { Company, DeskData, Holding, Idea, ImportLog, JobRun, Note, Thesis, Trade } from "./types";

const PAGE = 1000;

async function all<T>(table: string, select = "*", order?: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase().from(table).select(select).range(from, from + PAGE - 1);
    if (order) q = q.order(order, { ascending: true });
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) return out;
  }
}

const bySym = <T extends { symbol: string }>(rows: T[]) => Object.fromEntries(rows.map((r) => [r.symbol, r])) as Record<string, T>;

export async function loadDesk(): Promise<DeskData> {
  const [holdings, trades, ideas, theses, notes, imports, jobs] = await Promise.all([
    all<Holding>("holdings"),
    all<Trade>("trades", "id,trade_date,exec_time,symbol,side,qty,price,exchange", "id"),
    all<Idea>("ideas"),
    all<Thesis>("theses"),
    all<Note>("notes", "id,symbol,kind,body,created_at", "created_at"),
    supabase().from("imports").select("*").order("created_at", { ascending: false }).limit(10),
    supabase().from("job_runs").select("job,ran_at,ok,detail").order("ran_at", { ascending: false }).limit(10),
  ]);
  const symbols = [...new Set([...holdings.map((h) => h.symbol), ...trades.map((t) => t.symbol), ...ideas.map((i) => i.symbol)])];
  const companies: Company[] = [];
  for (let i = 0; i < symbols.length; i += 200) {
    const { data, error } = await supabase().from("companies").select("symbol,name,isin,sector,industry").in("symbol", symbols.slice(i, i + 200));
    if (error) throw new Error("companies: " + error.message);
    companies.push(...((data ?? []) as Company[]));
  }
  return {
    holdings: bySym(holdings),
    trades: trades.map((t) => ({ ...t, qty: Number(t.qty), price: Number(t.price), side: Number(t.side) as 1 | -1 })),
    ideas: bySym(ideas.map((i) => ({ ...i, tags: i.tags ?? [] }))),
    theses: bySym(theses),
    notes,
    companies: bySym(companies),
    imports: (imports.data ?? []) as ImportLog[],
    jobs: (jobs.data ?? []) as JobRun[],
  };
}

const check = ({ error }: { error: { message: string } | null }) => {
  if (error) throw new Error(error.message);
};

async function chunked<T>(rows: T[], fn: (part: T[]) => PromiseLike<{ error: { message: string } | null }>) {
  for (let i = 0; i < rows.length; i += 500) check(await fn(rows.slice(i, i + 500)));
}

/** Save a checked import: holdings replace the current list; trades are appended, duplicates skipped. */
export async function saveImport(p: { holdings: HoldingRow[] | null; trades: TradeRow[]; files: string[] }) {
  const db = supabase();
  const now = new Date().toISOString();
  const asOf = now.slice(0, 10);
  if (p.holdings) {
    const keep = new Set(p.holdings.map((h) => h.sym));
    const { data: existing, error } = await db.from("holdings").select("symbol");
    if (error) throw new Error(error.message);
    const gone = (existing ?? []).map((r) => r.symbol as string).filter((s) => !keep.has(s));
    if (gone.length) await chunked(gone, (part) => db.from("holdings").delete().in("symbol", part));
    await chunked(
      p.holdings.map((h) => ({
        symbol: h.sym,
        isin: h.isin || null,
        qty: h.qty,
        avg_cost: h.avg,
        ltp: h.ltp || null,
        ltp_at: h.ltp ? now : null,
        ltp_source: h.ltp ? "holdings_file" : null,
        sector: h.sector || null,
        source: "holdings",
        as_of: asOf,
      })),
      (part) => db.from("holdings").upsert(part, { onConflict: "symbol" }),
    );
  }
  if (p.trades.length) {
    await chunked(
      p.trades.map((t) => ({ id: t.id, trade_date: t.d, exec_time: t.t || null, symbol: t.s, side: t.b, qty: t.q, price: t.p, exchange: t.x || null })),
      (part) => db.from("trades").upsert(part, { onConflict: "id", ignoreDuplicates: true }),
    );
  }
  check(await db.from("imports").insert({ files: p.files, holdings_count: p.holdings?.length ?? 0, trades_count: p.trades.length }));
}

export async function addHolding(h: { symbol: string; qty: number; avg: number; ltp: number }) {
  check(
    await supabase()
      .from("holdings")
      .upsert({ symbol: h.symbol, qty: h.qty, avg_cost: h.avg, ltp: h.ltp, ltp_at: new Date().toISOString(), ltp_source: "manual", source: "manual" }, { onConflict: "symbol" }),
  );
}

export async function removeHolding(symbol: string) {
  check(await supabase().from("holdings").delete().eq("symbol", symbol));
}

export async function setHoldingPrice(symbol: string, ltp: number) {
  check(await supabase().from("holdings").update({ ltp, ltp_at: new Date().toISOString(), ltp_source: "manual" }).eq("symbol", symbol));
}

export async function saveIdea(i: Idea) {
  check(await supabase().from("ideas").upsert(i, { onConflict: "symbol" }));
}

export async function saveThesis(t: Thesis) {
  const { updated_at: _skip, ...row } = t;
  void _skip;
  check(await supabase().from("theses").upsert(row, { onConflict: "symbol" }));
}

export async function addNote(symbol: string, body: string): Promise<Note> {
  const { data, error } = await supabase().from("notes").insert({ symbol, body, kind: "journal" }).select("id,symbol,kind,body,created_at").single();
  if (error) throw new Error(error.message);
  return data as Note;
}

export async function deleteNote(id: string) {
  check(await supabase().from("notes").delete().eq("id", id));
}

/** A plain JSON export of everything you entered, for your own backups. */
export function backupJSON(D: DeskData) {
  return JSON.stringify(
    {
      app: "equity-desk",
      v: 2,
      at: new Date().toISOString(),
      holdings: Object.values(D.holdings),
      trades: D.trades,
      ideas: Object.values(D.ideas),
      theses: Object.values(D.theses),
      notes: D.notes,
    },
    null,
    1,
  );
}

// ---------------------------------------------------------------------------
// Prototype backup (the "Download backup" JSON from the Equity desk artifact).
// Merged in, never replacing what is already saved.
// ---------------------------------------------------------------------------
type LegacyIdea = {
  sym: string;
  stage?: string;
  thesis?: string;
  exit?: string;
  target?: string | number;
  stop?: string | number;
  conviction?: number;
  review?: string;
  tags?: string[];
  sector?: string;
  px?: number;
  journal?: { id: string; at: number; text: string }[];
};
type LegacyBackup = {
  app: "equity-desk";
  v: number;
  positions?: { sym: string; isin?: string; sector?: string; qty: number; avg: number; ltp?: number; src?: string }[];
  ideas?: LegacyIdea[];
  trades?: unknown[][];
};

export const isLegacyBackup = (o: unknown): o is LegacyBackup =>
  !!o && typeof o === "object" && (o as LegacyBackup).app === "equity-desk" && (o as LegacyBackup).v === 1;

const numOrNull = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) && n !== 0 ? n : null;
};
const STAGE_OK = new Set(["watch", "research", "ready", "holding", "exited", "rejected"]);

export function summariseLegacy(b: LegacyBackup) {
  return {
    holdings: b.positions?.length ?? 0,
    ideas: b.ideas?.length ?? 0,
    journal: (b.ideas ?? []).reduce((a, i) => a + (i.journal?.length ?? 0), 0),
    trades: b.trades?.length ?? 0,
  };
}

export async function saveLegacyBackup(b: LegacyBackup, fileName: string) {
  const db = supabase();
  const now = new Date().toISOString();
  const pos = b.positions ?? [];
  if (pos.length)
    await chunked(
      pos.map((p) => ({
        symbol: p.sym,
        isin: p.isin || null,
        qty: p.qty,
        avg_cost: p.avg,
        ltp: p.ltp || null,
        ltp_at: p.ltp ? now : null,
        ltp_source: p.ltp ? "holdings_file" : null,
        sector: p.sector || null,
        source: p.src === "manual" ? "manual" : "holdings",
      })),
      (part) => db.from("holdings").upsert(part, { onConflict: "symbol" }),
    );
  const ideas = b.ideas ?? [];
  if (ideas.length) {
    await chunked(
      ideas.map((i) => ({
        symbol: i.sym,
        stage: STAGE_OK.has(i.stage ?? "") ? i.stage : "watch",
        sector: i.sector || null,
        conviction: i.conviction || null,
        review_date: i.review || null,
        tags: i.tags ?? [],
        price_override: numOrNull(i.px),
      })),
      (part) => db.from("ideas").upsert(part, { onConflict: "symbol" }),
    );
    const th = ideas.filter((i) => i.thesis?.trim() || i.exit?.trim() || numOrNull(i.target) || numOrNull(i.stop));
    if (th.length)
      await chunked(
        th.map((i) => ({ symbol: i.sym, thesis: i.thesis ?? "", exit_trigger: i.exit ?? "", target_price: numOrNull(i.target), stop_price: numOrNull(i.stop) })),
        (part) => db.from("theses").upsert(part, { onConflict: "symbol" }),
      );
    const notes = ideas.flatMap((i) => (i.journal ?? []).map((j) => ({ symbol: i.sym, kind: "journal", body: j.text, created_at: new Date(j.at).toISOString() })));
    if (notes.length) await chunked(notes, (part) => db.from("notes").insert(part));
  }
  const trades = (b.trades ?? []).map((a) => ({
    id: String(a[6]),
    trade_date: String(a[0]),
    exec_time: a[1] ? String(a[1]) : null,
    symbol: String(a[2]),
    side: Number(a[3]) > 0 ? 1 : -1,
    qty: Number(a[4]),
    price: Number(a[5]),
    exchange: a[7] ? String(a[7]) : null,
  }));
  if (trades.length) await chunked(trades, (part) => db.from("trades").upsert(part, { onConflict: "id", ignoreDuplicates: true }));
  check(await db.from("imports").insert({ files: [fileName], holdings_count: pos.length, trades_count: trades.length, kind: "prototype_backup" }));
}
