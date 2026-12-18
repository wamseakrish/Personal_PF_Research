// Portfolio model: turns stored rows into what the screens show.
// Ported from the prototype's model(); pure, so it is unit-tested.
import { fifo, type FifoResult, type TradeRow } from "./zerodha/parse";
import type { DeskData, Idea, Thesis, Trade } from "./types";

export type PositionView = {
  sym: string;
  name: string | null;
  qty: number;
  avg: number;
  ltp: number;
  ltpAt: string | null;
  ltpSource: string | null;
  inv: number;
  val: number;
  pl: number;
  plp: number;
  w: number;
  sector: string;
  since: string | null;
  real: number;
  source: string;
  idea?: Idea;
  thesis?: Thesis;
};

export type PortfolioModel = {
  list: PositionView[];
  tot: { inv: number; val: number };
  real: number;
  fromHoldingsFile: boolean;
  F: Record<string, FifoResult>;
};

export const toTradeRow = (t: Trade): TradeRow => ({
  d: t.trade_date,
  t: t.exec_time ?? "",
  s: t.symbol,
  b: t.side,
  q: Number(t.qty),
  p: Number(t.price),
  id: t.id,
  x: t.exchange ?? "",
});

export function buildModel(D: DeskData, F: Record<string, FifoResult> = fifo(D.trades.map(toTradeRow))): PortfolioModel {
  const has = Object.keys(D.holdings).length > 0;
  type Base = { sym: string; qty: number; avg: number; ltp: number | null; ltpAt: string | null; ltpSource: string | null; sector: string; source: string };
  const base: Base[] = has
    ? Object.values(D.holdings).map((h) => ({
        sym: h.symbol,
        qty: Number(h.qty),
        avg: Number(h.avg_cost),
        ltp: h.ltp == null ? null : Number(h.ltp),
        ltpAt: h.ltp_at,
        ltpSource: h.ltp_source,
        sector: h.sector ?? "",
        source: h.source,
      }))
    : Object.values(F)
        .filter((o) => o.qty > 1e-6)
        .map((o) => ({ sym: o.sym, qty: o.qty, avg: o.avg, ltp: o.last, ltpAt: o.lastD, ltpSource: "last_trade", sector: "", source: "trades" }));

  const list: PositionView[] = base.map((p) => {
    const idea = D.ideas[p.sym];
    const co = D.companies[p.sym];
    const ltp = p.source === "trades" && idea?.price_override ? Number(idea.price_override) : p.ltp || p.avg;
    const inv = p.qty * p.avg;
    const val = p.qty * ltp;
    const f = F[p.sym];
    return {
      sym: p.sym,
      name: co?.name ?? null,
      qty: p.qty,
      avg: p.avg,
      ltp,
      ltpAt: p.source === "trades" && idea?.price_override ? null : p.ltpAt,
      ltpSource: p.source === "trades" && idea?.price_override ? "manual" : p.ltpSource,
      inv,
      val,
      pl: val - inv,
      plp: inv ? ((val - inv) / inv) * 100 : 0,
      w: 0,
      sector: idea?.sector || p.sector || co?.sector || "Unassigned",
      since: f?.since || f?.first || null,
      real: f?.real || 0,
      source: p.source,
      idea,
      thesis: D.theses[p.sym],
    };
  });
  const tot = list.reduce((a, r) => ({ inv: a.inv + r.inv, val: a.val + r.val }), { inv: 0, val: 0 });
  list.forEach((r) => (r.w = tot.val ? (r.val / tot.val) * 100 : 0));
  const real = Object.values(F).reduce((a, o) => a + o.real, 0);
  return { list, tot, real, fromHoldingsFile: has, F };
}

export type ThesisState = { key: "due" | "ok" | "none"; label: string };
export function thesisState(idea: Idea | undefined, thesis: Thesis | undefined, today: string): ThesisState {
  if (idea?.review_date && idea.review_date <= today) return { key: "due", label: "Review due" };
  if (thesis?.thesis?.trim()) return { key: "ok", label: "Written" };
  return { key: "none", label: "None yet" };
}

export type HoldingsDiff = { added: string[]; changed: string[]; removed: string[]; inv: number; val: number };
/** What a holdings import will do, shown before it saves. */
export function diffHoldings(current: DeskData["holdings"], incoming: { sym: string; qty: number; avg: number; ltp: number }[]): HoldingsDiff {
  const byIn = new Map(incoming.map((r) => [r.sym, r]));
  return {
    added: incoming.filter((r) => !current[r.sym]).map((r) => r.sym),
    changed: incoming
      .filter((r) => current[r.sym] && (Number(current[r.sym].qty) !== r.qty || Math.abs(Number(current[r.sym].avg_cost) - r.avg) > 0.005))
      .map((r) => r.sym),
    removed: Object.keys(current).filter((s) => !byIn.has(s)),
    inv: incoming.reduce((a, r) => a + r.qty * r.avg, 0),
    val: incoming.reduce((a, r) => a + r.qty * (r.ltp || r.avg), 0),
  };
}
