"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { addHolding, backupJSON } from "@/lib/desk";
import { big, fmtDate, int, pct, rs, rs2, signed, todayISO, tone } from "@/lib/format";
import { buildModel, thesisState, type PortfolioModel, type PositionView } from "@/lib/portfolio";
import { useDesk } from "./DeskProvider";
import { useImport } from "./ImportDialog";
import { StockDrawer } from "./StockDrawer";

const SEG = [
  ["#04140d", "#fff"],
  ["#ffffff", "#04140d"],
  ["#ffd6e0", "#04140d"],
  ["#0b3b27", "#fff"],
  ["#b7f0d6", "#04140d"],
  ["#7a1f3d", "#fff"],
  ["#e9ede9", "#04140d"],
  ["#3a3f3c", "#fff"],
];
const COLS: [SortKey, string][] = [
  ["sym", "Stock"],
  ["qty", "Qty"],
  ["avg", "Avg cost"],
  ["ltp", "Price"],
  ["val", "Value"],
  ["pl", "P&L"],
  ["plp", "P&L %"],
  ["w", "Weight"],
  ["th", "Thesis"],
];
type SortKey = "sym" | "qty" | "avg" | "ltp" | "val" | "pl" | "plp" | "w" | "th";

export function Portfolio() {
  const { D, reload } = useDesk();
  const M = useMemo(() => buildModel(D), [D]);
  const [open, setOpen] = useState<string | null>(null);
  const { handleFiles, dialog } = useImport();
  const fileRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pick = () => fileRef.current?.click();

  useEffect(() => {
    const dragover = (e: DragEvent) => {
      e.preventDefault();
      setOver(true);
    };
    const leave = (e: DragEvent) => !e.relatedTarget && setOver(false);
    const drop = (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      handleFiles([...(e.dataTransfer?.files ?? [])]);
    };
    addEventListener("dragover", dragover);
    addEventListener("dragleave", leave);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragover", dragover);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", drop);
    };
  }, [handleFiles]);

  const any = M.list.length > 0 || D.trades.length > 0;

  return (
    <main>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.xlsx,.json,text/csv"
        multiple
        hidden
        onChange={(e) => {
          handleFiles([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {!any && <EmptyHero pick={pick} over={over} />}
      {M.list.length > 0 && (
        <>
          <Hero M={M} hasTrades={D.trades.length > 0} onOpen={setOpen} jobs={D.jobs} />
          <Holdings M={M} onOpen={setOpen} pick={pick} onAdded={reload} />
          <Insights M={M} />
        </>
      )}
      {D.trades.length > 0 && <Realised M={M} onOpen={setOpen} />}
      <DataSection pick={pick} />
      {open && <StockDrawer key={open} sym={open} M={M} onClose={() => setOpen(null)} />}
      {dialog}
    </main>
  );
}

function EmptyHero({ pick, over }: { pick: () => void; over: boolean }) {
  return (
    <section className="band hero">
      <div className="wrap empty">
        <div>
          <h1>Bring in your Zerodha portfolio</h1>
          <p>Drop the files you download from Zerodha Console. They are saved to your private database.</p>
          <ol className="steps">
            <li>
              <b>Holdings:</b> Console, Portfolio, Holdings, then Download (CSV or XLSX).
            </li>
            <li>
              <b>Tradebook</b> (optional, for realised P&amp;L and holding dates): Console, Reports, Tradebook, Equity, choose a date range, then
              Download CSV. Repeat for earlier years; duplicates are skipped.
            </li>
            <li>
              <b>Moving from the prototype?</b> Drop the backup JSON you downloaded from the Equity desk artifact to bring over theses and journals.
            </li>
          </ol>
        </div>
        <div
          className={"drop" + (over ? " over" : "")}
          tabIndex={0}
          role="button"
          aria-label="Choose Zerodha files to import"
          onClick={pick}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              pick();
            }
          }}
        >
          <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
            <rect x="12" y="6" width="40" height="52" rx="6" fill="none" stroke="currentColor" strokeWidth="3" />
            <path d="M20 22h24M20 30h24M20 38h14" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            <circle cx="46" cy="46" r="12" fill="currentColor" />
            <path d="M46 40v12M40 46h12" stroke="var(--em)" strokeWidth="3" strokeLinecap="round" />
          </svg>
          <strong>Drop holdings or tradebook here</strong>
          <span>CSV or XLSX, one or several at once</span>
          <button type="button" className="solid" onClick={(e) => (e.stopPropagation(), pick())}>
            Choose files
          </button>
        </div>
      </div>
    </section>
  );
}

function Hero({ M, hasTrades, onOpen, jobs }: { M: PortfolioModel; hasTrades: boolean; onOpen: (s: string) => void; jobs: { job: string; ran_at: string; ok: boolean }[] }) {
  const [alloc, setAlloc] = useState<"stock" | "sector">("stock");
  const pl = M.tot.val - M.tot.inv;
  const plp = M.tot.inv ? (pl / M.tot.inv) * 100 : 0;
  const kv: [string, string][] = [
    ["Invested", big(M.tot.inv)],
    ["Unrealised P&L", (pl < 0 ? "−" : "+") + big(Math.abs(pl))],
    ["Realised P&L", hasTrades ? (M.real < 0 ? "−" : "+") + big(Math.abs(M.real)) : "Add tradebook"],
    ["Holdings", String(M.list.length)],
  ];
  let parts: { n: string; w: number; sym: string | null; o?: boolean }[];
  if (alloc === "sector") {
    const g: Record<string, number> = {};
    M.list.forEach((r) => (g[r.sector] = (g[r.sector] || 0) + r.w));
    parts = Object.entries(g)
      .map(([n, w]) => ({ n, w, sym: null }))
      .sort((a, b) => b.w - a.w);
  } else parts = [...M.list].sort((a, b) => b.w - a.w).map((r) => ({ n: r.sym, w: r.w, sym: r.sym }));
  const top = parts.slice(0, 8);
  const rest = parts.slice(8);
  const ow = rest.reduce((a, p) => a + p.w, 0);
  if (ow > 0) top.push({ n: rest.length + " others", w: ow, sym: null, o: true });
  const t5 = parts.slice(0, alloc === "sector" ? 1 : 5).reduce((a, p) => a + p.w, 0);
  const priced = M.list.map((r) => r.ltpAt).filter(Boolean).sort().pop();
  const lastJob = jobs.find((j) => j.job === "holding_prices");

  return (
    <section className="band hero">
      <div className="wrap">
        <div className="kpis">
          <div className="big">
            <span className="lbl">Current value</span>
            <strong>{big(M.tot.val)}</strong>
            <span className="chip">
              {(pl >= 0 ? "Up " : "Down ") + pct(plp).replace(/^[+−]/, "")} overall
            </span>
            {priced && (
              <p className="fresh">
                Prices as of {fmtDate(priced)}
                {lastJob && !lastJob.ok ? " · last nightly price update failed" : ""}
              </p>
            )}
          </div>
          <dl className="kv">
            {kv.map(([a, b]) => (
              <div key={a}>
                <dt>{a}</dt>
                <dd>{b}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="allochead">
          <h2>Allocation</h2>
          <div className="seg" role="group" aria-label="Allocation view">
            <button type="button" aria-pressed={alloc === "stock"} onClick={() => setAlloc("stock")}>
              By stock
            </button>
            <button type="button" aria-pressed={alloc === "sector"} onClick={() => setAlloc("sector")}>
              By sector
            </button>
          </div>
        </div>
        <div className="bar">
          {top.map((p, i) => {
            const [bg, fg] = p.o ? ["transparent", "currentColor"] : SEG[i % SEG.length];
            return (
              <div
                key={p.n}
                style={{ flex: `${p.w} 1 0`, background: bg, color: fg }}
                title={`${p.n} ${p.w.toFixed(1)}%`}
                onClick={p.sym ? () => onOpen(p.sym!) : undefined}
              >
                {p.w >= 5 && (
                  <>
                    <b>{p.n}</b>
                    <span>{p.w.toFixed(1)}%</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <p className="barnote">
          {alloc === "sector"
            ? `Largest sector, ${parts[0]?.n}, is ${t5.toFixed(0)}% of the portfolio.`
            : `Top ${Math.min(5, parts.length)} holdings are ${t5.toFixed(0)}% of the portfolio.`}
        </p>
      </div>
    </section>
  );
}

function Holdings({ M, onOpen, pick, onAdded }: { M: PortfolioModel; onOpen: (s: string) => void; pick: () => void; onAdded: () => Promise<void> }) {
  const { setStatus } = useDesk();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ k: SortKey; d: 1 | -1 }>({ k: "val", d: -1 });
  const [adding, setAdding] = useState(false);
  const today = todayISO();
  const ts = (r: PositionView) => thesisState(r.idea, r.thesis, today);
  const ql = q.trim().toLowerCase();
  const rows = M.list
    .filter((r) => !ql || r.sym.toLowerCase().includes(ql) || r.sector.toLowerCase().includes(ql) || (r.name ?? "").toLowerCase().includes(ql))
    .sort((a, b) => {
      const x = sort.k === "th" ? ts(a).label : a[sort.k];
      const y = sort.k === "th" ? ts(b).label : b[sort.k];
      return (typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number)) * sort.d;
    });
  const mw = Math.max(...M.list.map((r) => r.w), 1);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const symbol = String(f.get("sym") ?? "").trim().toUpperCase();
    const qty = parseFloat(String(f.get("qty")));
    const avg = parseFloat(String(f.get("avg")));
    const ltp = parseFloat(String(f.get("ltp"))) || avg;
    if (!symbol || !(qty > 0)) return;
    try {
      await addHolding({ symbol, qty, avg, ltp });
      setAdding(false);
      await onAdded();
    } catch (err) {
      setStatus("Could not add holding: " + (err as Error).message);
    }
  }

  return (
    <section className="band">
      <div className="wrap">
        <div className="toolbar">
          <h2>Holdings</h2>
          <span className="sp" />
          <input type="search" placeholder="Search stock or sector" aria-label="Search holdings" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="button" onClick={() => setAdding((a) => !a)}>
            Add holding
          </button>
          <button type="button" className="solid" onClick={pick}>
            Import files
          </button>
        </div>
        {adding && (
          <form className="addf on" onSubmit={submit}>
            <div>
              <label htmlFor="aSym">Symbol</label>
              <input id="aSym" name="sym" required autoComplete="off" placeholder="e.g. HDFCBANK" autoFocus />
            </div>
            <div>
              <label htmlFor="aQty">Quantity</label>
              <input id="aQty" name="qty" type="number" step="any" min="0" required />
            </div>
            <div>
              <label htmlFor="aAvg">Average price</label>
              <input id="aAvg" name="avg" type="number" step="any" min="0" required />
            </div>
            <div>
              <label htmlFor="aLtp">Current price</label>
              <input id="aLtp" name="ltp" type="number" step="any" min="0" />
            </div>
            <div>
              <button type="submit" className="solid">
                Save holding
              </button>
            </div>
          </form>
        )}
        {!M.fromHoldingsFile && (
          <p className="small mut">
            Built from your tradebook because no holdings file is imported yet. Prices are your last trade price until you import holdings or set one
            by hand.
          </p>
        )}
        <div className="scroll">
          <table className="stack">
            <thead>
              <tr>
                {COLS.map(([k, l], i) => (
                  <th key={k} className={i && i < 8 ? "num" : ""} aria-sort={sort.k === k ? (sort.d > 0 ? "ascending" : "descending") : undefined}>
                    <button
                      type="button"
                      onClick={() => setSort((s) => (s.k === k ? { k, d: (-s.d) as 1 | -1 } : { k, d: k === "sym" || k === "th" ? 1 : -1 }))}
                    >
                      {l}
                      {sort.k === k ? (sort.d > 0 ? " ↑" : " ↓") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length ? (
                rows.map((r) => {
                  const t = ts(r);
                  return (
                    <tr key={r.sym} tabIndex={0} onClick={() => onOpen(r.sym)} onKeyDown={(e) => e.key === "Enter" && onOpen(r.sym)}>
                      <td className="sym" data-l="Stock">
                        <b>{r.sym}</b>
                        <span>{r.sector}</span>
                      </td>
                      <td className="num" data-l="Qty">
                        {int(r.qty)}
                      </td>
                      <td className="num" data-l="Avg cost">
                        {rs2(r.avg)}
                      </td>
                      <td className="num" data-l="Price">
                        {rs2(r.ltp)}
                      </td>
                      <td className="num" data-l="Value">
                        {rs(r.val)}
                      </td>
                      <td className={"num " + tone(r.pl)} data-l="P&L">
                        {signed(r.pl)}
                      </td>
                      <td className={"num " + tone(r.pl)} data-l="P&L %">
                        {pct(r.plp)}
                      </td>
                      <td className="num" data-l="Weight">
                        {r.w.toFixed(1)}%<span className="wbar" style={{ width: ((r.w / mw) * 40).toFixed(1) + "px" }} />
                      </td>
                      <td data-l="Thesis">
                        <span className={"dot " + (t.key === "none" ? "" : t.key)}>{t.label}</span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} className="mut">
                    No holdings match “{q}”.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function DivBar({ sym, v, mx, onClick }: { sym: string; v: number; mx: number; onClick?: () => void }) {
  const w = ((Math.abs(v) / mx) * 100).toFixed(1) + "%";
  return (
    <div className="drow" onClick={onClick} style={onClick ? { cursor: "pointer" } : undefined}>
      <b>{sym}</b>
      <span className="l">{v < 0 && <i style={{ width: w }} />}</span>
      <span className="r">{v > 0 && <i style={{ width: w }} />}</span>
      <span className={"num " + tone(v)} style={{ fontWeight: 700 }}>
        {signed(v)}
      </span>
    </div>
  );
}

function Insights({ M }: { M: PortfolioModel }) {
  const today = todayISO();
  const s = [...M.list].sort((a, b) => Math.abs(b.pl) - Math.abs(a.pl)).slice(0, 12);
  const mx = Math.max(...s.map((r) => Math.abs(r.pl)), 1);
  const g: Record<string, number> = {};
  M.list.forEach((r) => (g[r.sector] = (g[r.sector] || 0) + r.w));
  const sec = Object.entries(g).sort((a, b) => b[1] - a[1]);
  const sm = Math.max(...sec.map((x) => x[1]), 1);
  const wr = M.list.filter((r) => r.thesis?.thesis?.trim()).length;
  const due = M.list.filter((r) => thesisState(r.idea, r.thesis, today).key === "due").length;
  return (
    <section className="band pink">
      <div className="wrap cols">
        <div>
          <h2>Where the P&amp;L comes from</h2>
          <p className="mut small">Unrealised gain or loss per stock, largest first.</p>
          <div className="div">
            {s.map((r) => (
              <DivBar key={r.sym} sym={r.sym} v={r.pl} mx={mx} />
            ))}
          </div>
        </div>
        <div>
          <h2>Sector exposure</h2>
          <div style={{ marginTop: 12 }}>
            {sec.map(([n, w]) => (
              <div className="hrow" key={n}>
                <b>{n}</b>
                <i style={{ width: ((w / sm) * 100).toFixed(1) + "%" }} />
                <span className="num">{w.toFixed(1)}%</span>
              </div>
            ))}
            {g.Unassigned && <p className="small mut">Set a sector on any stock from its panel.</p>}
          </div>
          <p className="callout" style={{ marginTop: 24 }}>
            {wr} of {M.list.length} holdings have a written thesis
            {due ? `, and ${due} ${due === 1 ? "is" : "are"} due for review.` : "."}
          </p>
        </div>
      </div>
    </section>
  );
}

function Realised({ M, onOpen }: { M: PortfolioModel; onOpen: (s: string) => void }) {
  const { D } = useDesk();
  const o = Object.values(M.F)
    .filter((x) => Math.abs(x.real) > 0.5)
    .sort((a, b) => b.real - a.real);
  const mx = Math.max(...o.map((x) => Math.abs(x.real)), 1);
  const un = Object.values(M.F).filter((x) => x.unmatched > 0);
  const ds = D.trades.map((t) => t.trade_date).sort();
  return (
    <section className="band">
      <div className="wrap">
        <h2>Realised P&amp;L from your tradebook</h2>
        <p className="mut small">
          {D.trades.length} trades from {fmtDate(ds[0])} to {fmtDate(ds[ds.length - 1])}, first in first out.
          {un.length > 0 && ` Sells with no matching buy in the imported range: ${un.map((x) => x.sym).join(", ")}. Import older tradebooks to fix these.`}
        </p>
        <div className="div">
          {o.length ? o.map((x) => <DivBar key={x.sym} sym={x.sym} v={x.real} mx={mx} onClick={() => onOpen(x.sym)} />) : <p className="mut">No sells in the imported trades yet.</p>}
        </div>
      </div>
    </section>
  );
}

function DataSection({ pick }: { pick: () => void }) {
  const { D } = useDesk();
  const [msg, setMsg] = useState("");
  function download() {
    const blob = new Blob([backupJSON(D)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "equity-desk-backup-" + todayISO() + ".json";
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg("Backup downloaded.");
  }
  const nIdeas = Object.keys(D.ideas).length;
  return (
    <section className="band data">
      <div className="wrap cols">
        <div>
          <h3>Your data</h3>
          <ul className="small">
            {D.imports.length ? (
              D.imports.slice(0, 6).map((x) => (
                <li key={x.id}>
                  {new Date(x.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}:{" "}
                  {[x.holdings_count ? x.holdings_count + " holdings" : "", x.trades_count ? x.trades_count + " new trades" : ""].filter(Boolean).join(", ") ||
                    "nothing new"}
                </li>
              ))
            ) : (
              <li>No imports yet.</li>
            )}
            <li>{nIdeas} stocks with notes saved.</li>
            {D.jobs.slice(0, 2).map((j) => (
              <li key={j.job + j.ran_at}>
                Nightly {j.job.replace("_", " ")}: {j.ok ? "ran" : "failed"} {fmtDate(j.ran_at)}
              </li>
            ))}
          </ul>
          <div className="btns">
            <button type="button" onClick={download}>
              Download backup
            </button>
            <button type="button" onClick={pick}>
              Import files
            </button>
          </div>
          <p className="small mut">{msg}</p>
        </div>
        <div className="small">
          <h3>How imports work</h3>
          <p>
            A holdings file replaces your current list of holdings, and you see what will be added, changed and removed before it saves. Thesis notes
            and journals are kept separately and are never touched by an import.
          </p>
          <p>
            A tradebook adds trades and skips ones already imported. Realised P&amp;L is first in, first out on equity trades only; splits, bonuses
            and transfers in are not adjusted, so sells with no matching buy are flagged.
          </p>
          <p>Prices come from your last holdings file, and are refreshed each weekday evening from the NSE closing prices once the nightly job is set up.</p>
        </div>
      </div>
    </section>
  );
}
