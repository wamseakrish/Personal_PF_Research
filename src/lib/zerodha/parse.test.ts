import { describe, expect, it } from "vitest";
import { csv, dateISO, detect, fifo, num, parseHoldings, parseTrades, type TradeRow } from "./parse";
import { buildModel, diffHoldings, thesisState } from "../portfolio";
import { emptyDesk } from "../types";

const HOLDINGS_CSV = `\ufeff"Instrument","Qty.","Avg. cost","LTP","Cur. val","P&L","Net chg.","Day chg."\r
"HDFCBANK",120,"1,452.40",1738.5,208620,34332,23.6,0.4\r
"TCS",40,3320.5,3905,156200,23380,17.6,-0.2\r
"ZERO",0,10,10,0,0,0,0\r
"Total",,,,,,,\r
`;

// Console XLSX-style: preamble rows then a header with pledged columns.
const HOLDINGS_CONSOLE = [
  ["Client ID", "AB1234"],
  [],
  ["Symbol", "ISIN", "Sector", "Quantity Available", "Quantity Discrepant", "Quantity Long Term", "Quantity Pledged (Margin)", "Quantity Pledged (Loan)", "Average Price", "Previous Closing Price", "Unrealized P&L"],
  ["ICICIBANK", "INE090A01021", "BANKS", 100, 0, 100, 50, 0, 880.2, 1312.6, 0],
];

const TRADES_CSV = `symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time
INFY,INE009A01021,2024-01-10,NSE,EQ,EQ,buy,false,10.000000,1500.00,1001,1,2024-01-10T10:00:00
INFY,INE009A01021,2024-02-10,NSE,EQ,EQ,buy,false,10.000000,1600.00,1002,2,2024-02-10T10:00:00
INFY,INE009A01021,2024-03-10,NSE,EQ,EQ,sell,false,15.000000,1700.00,1003,3,2024-03-10T10:00:00
NIFTY24MARFUT,,2024-03-10,NFO,FO,,buy,false,50,22000,1004,4,2024-03-10T10:00:00
WIPRO,INE075A01022,10-03-2024,NSE,EQ,EQ,sell,false,5,450,1005,5,2024-03-10T11:00:00
`;

describe("csv", () => {
  it("handles quotes, commas in quotes, BOM and CRLF", () => {
    const r = csv(HOLDINGS_CSV);
    expect(r[0][0]).toBe("Instrument");
    expect(r[1][2]).toBe("1,452.40");
    expect(r).toHaveLength(5);
  });
  it("unescapes doubled quotes", () => {
    expect(csv('a,"b ""c"""\n')).toEqual([["a", 'b "c"']]);
  });
});

describe("num and dateISO", () => {
  it("parses rupee strings", () => {
    expect(num("₹1,23,456.50")).toBe(123456.5);
    expect(num("")).toBe(0);
    expect(num(null)).toBe(0);
  });
  it("normalises dates", () => {
    expect(dateISO("2024-1-5")).toBe("2024-01-05");
    expect(dateISO("05-01-2024")).toBe("2024-01-05");
    expect(dateISO(new Date(2024, 0, 5))).toBe("2024-01-05");
    expect(dateISO("")).toBe("");
  });
});

describe("holdings", () => {
  it("parses a Kite holdings CSV and skips zero and total rows", () => {
    const rows = csv(HOLDINGS_CSV);
    const d = detect(rows)!;
    expect(d.type).toBe("holdings");
    const h = parseHoldings(rows, d);
    expect(h.map((x) => x.sym)).toEqual(["HDFCBANK", "TCS"]);
    expect(h[0]).toMatchObject({ qty: 120, avg: 1452.4, ltp: 1738.5 });
  });
  it("finds the header after a preamble and adds pledged quantity", () => {
    const d = detect(HOLDINGS_CONSOLE)!;
    expect(d).toMatchObject({ type: "holdings", i: 2 });
    const [h] = parseHoldings(HOLDINGS_CONSOLE, d);
    expect(h).toMatchObject({ sym: "ICICIBANK", isin: "INE090A01021", sector: "BANKS", qty: 150, avg: 880.2, ltp: 1312.6 });
  });
});

describe("tradebook and FIFO", () => {
  const rows = csv(TRADES_CSV);
  const d = detect(rows)!;
  const { rows: trades, skipped } = parseTrades(rows, d);

  it("keeps equity trades only and builds stable ids", () => {
    expect(d.type).toBe("trades");
    expect(skipped).toBe(1);
    expect(trades).toHaveLength(4);
    expect(trades[0].id).toBe("NSE:1001");
    expect(trades[4 - 1]).toMatchObject({ s: "WIPRO", d: "2024-03-10", b: -1 });
  });

  it("matches sells to the oldest buys", () => {
    const F = fifo(trades);
    // sold 10 @1500 and 5 @1600 at 1700 → 2000 + 500
    expect(F.INFY.real).toBeCloseTo(2500);
    expect(F.INFY.qty).toBe(5);
    expect(F.INFY.avg).toBe(1600);
    expect(F.INFY.since).toBe("2024-02-10");
    expect(F.WIPRO.unmatched).toBe(5);
  });

  it("builds positions from trades when no holdings file exists", () => {
    const D = emptyDesk();
    D.trades = trades.map((t: TradeRow) => ({ id: t.id, trade_date: t.d, exec_time: t.t, symbol: t.s, side: t.b, qty: t.q, price: t.p, exchange: t.x }));
    const M = buildModel(D);
    expect(M.fromHoldingsFile).toBe(false);
    expect(M.list).toHaveLength(1);
    expect(M.list[0]).toMatchObject({ sym: "INFY", qty: 5, ltp: 1700, inv: 8000, val: 8500, w: 100 });
    expect(M.real).toBeCloseTo(2500);
  });
});

describe("model helpers", () => {
  it("diffs a holdings import against what is saved", () => {
    const D = emptyDesk();
    D.holdings.TCS = { symbol: "TCS", isin: null, qty: 30, avg_cost: 3320.5, ltp: 3900, ltp_at: null, ltp_source: null, sector: null, source: "holdings", as_of: null };
    D.holdings.OLD = { ...D.holdings.TCS, symbol: "OLD" };
    const diff = diffHoldings(D.holdings, [
      { sym: "TCS", qty: 40, avg: 3320.5, ltp: 3905 },
      { sym: "HDFCBANK", qty: 10, avg: 100, ltp: 0 },
    ]);
    expect(diff).toMatchObject({ added: ["HDFCBANK"], changed: ["TCS"], removed: ["OLD"] });
    expect(diff.val).toBe(40 * 3905 + 10 * 100);
  });
  it("computes weights and sector fallbacks", () => {
    const D = emptyDesk();
    D.holdings.A = { symbol: "A", isin: null, qty: 1, avg_cost: 100, ltp: 300, ltp_at: null, ltp_source: null, sector: "Banks", source: "holdings", as_of: null };
    D.holdings.B = { ...D.holdings.A, symbol: "B", ltp: 100, sector: null };
    D.ideas.A = { symbol: "A", stage: "holding", sector: "Private banks", conviction: 4, review_date: null, tags: [], price_override: null };
    const M = buildModel(D);
    const a = M.list.find((r) => r.sym === "A")!;
    expect(a.w).toBe(75);
    expect(a.sector).toBe("Private banks");
    expect(M.list.find((r) => r.sym === "B")!.sector).toBe("Unassigned");
  });
  it("flags reviews that are due", () => {
    const idea = { symbol: "A", stage: "holding" as const, sector: null, conviction: null, review_date: "2026-01-01", tags: [], price_override: null };
    expect(thesisState(idea, undefined, "2026-01-01").key).toBe("due");
    expect(thesisState(undefined, { symbol: "A", thesis: "x", exit_trigger: "", target_price: null, stop_price: null }, "2026-01-01").key).toBe("ok");
    expect(thesisState(undefined, undefined, "2026-01-01").key).toBe("none");
  });
});
