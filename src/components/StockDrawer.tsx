"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { addNote, deleteNote, removeHolding, saveIdea, saveThesis, setHoldingPrice } from "@/lib/desk";
import { fmtDate, int, pct, rs, rs2, signed } from "@/lib/format";
import type { PortfolioModel } from "@/lib/portfolio";
import { STAGES, type Idea, type Thesis } from "@/lib/types";
import { useDesk } from "./DeskProvider";

const blankIdea = (symbol: string, held: boolean): Idea => ({
  symbol,
  stage: held ? "holding" : "watch",
  sector: null,
  conviction: null,
  review_date: null,
  tags: [],
  price_override: null,
});
const blankThesis = (symbol: string): Thesis => ({ symbol, thesis: "", exit_trigger: "", target_price: null, stop_price: null });
const n = (v: string) => {
  const x = parseFloat(v);
  return Number.isFinite(x) && x > 0 ? x : null;
};

/** Debounced autosave so typing does not hit the database on every key. */
function useAutosave<T>(save: (v: T) => Promise<void>, onState: (s: string) => void) {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<T | null>(null);
  const flush = async () => {
    if (t.current) clearTimeout(t.current);
    t.current = null;
    const v = latest.current;
    latest.current = null;
    if (v == null) return;
    try {
      await save(v);
      onState("Saved " + new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }));
    } catch (e) {
      onState("Could not save: " + (e as Error).message);
    }
  };
  const queue = (v: T) => {
    latest.current = v;
    onState("Saving…");
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(flush, 700);
  };
  return { queue, flush };
}

export function StockDrawer({ sym, M, onClose }: { sym: string; M: PortfolioModel; onClose: () => void }) {
  const { D, setD, reload } = useDesk();
  const r = M.list.find((x) => x.sym === sym);
  const f = M.F[sym];
  const held = !!D.holdings[sym] || (f?.qty ?? 0) > 0;
  const [idea, setIdea] = useState<Idea>(() => D.ideas[sym] ?? blankIdea(sym, held));
  const [th, setTh] = useState<Thesis>(() => D.theses[sym] ?? blankThesis(sym));
  const [saved, setSaved] = useState("");
  const [entry, setEntry] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);

  const ideaSave = useAutosave<Idea>(async (v) => {
    await saveIdea(v);
    setD((d) => ({ ...d, ideas: { ...d.ideas, [v.symbol]: v } }));
  }, setSaved);
  const thSave = useAutosave<Thesis>(async (v) => {
    await saveThesis(v);
    setD((d) => ({ ...d, theses: { ...d.theses, [v.symbol]: v } }));
  }, setSaved);

  const upIdea = (p: Partial<Idea>) => {
    const v = { ...idea, ...p };
    setIdea(v);
    ideaSave.queue(v);
  };
  const upTh = (p: Partial<Thesis>) => {
    const v = { ...th, ...p };
    setTh(v);
    thSave.queue(v);
  };

  const close = async () => {
    await Promise.all([ideaSave.flush(), thSave.flush()]);
    onClose();
  };

  useEffect(() => {
    closeRef.current?.focus();
    document.body.classList.add("dopen");
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", k);
    return () => {
      document.body.classList.remove("dopen");
      removeEventListener("keydown", k);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const journal = useMemo(
    () => D.notes.filter((x) => x.symbol === sym && x.kind === "journal").sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [D.notes, sym],
  );
  const trades = (f?.list ?? []).slice().reverse();
  const sectors = [...new Set(M.list.map((x) => x.sector).filter((x) => x !== "Unassigned"))];

  const stats: [string, string][] = r
    ? [
        ["Quantity", int(r.qty)],
        ["Avg cost", rs2(r.avg)],
        ["Value", rs(r.val)],
        ["Unrealised", signed(r.pl) + " (" + pct(r.plp) + ")"],
        ["Weight", r.w.toFixed(1) + "%"],
        ["Held since", r.since ? fmtDate(r.since) : "Add tradebook"],
      ]
    : [
        ["Status", "Not held"],
        ["Realised", f ? signed(f.real) : "None"],
      ];
  if (r && f) stats.push(["Realised", signed(f.real)]);

  async function changePrice(v: string) {
    const p = n(v);
    if (!p) return;
    try {
      if (D.holdings[sym]) {
        await setHoldingPrice(sym, p);
        setD((d) => ({ ...d, holdings: { ...d.holdings, [sym]: { ...d.holdings[sym], ltp: p, ltp_source: "manual", ltp_at: new Date().toISOString() } } }));
        setSaved("Price saved");
      } else upIdea({ price_override: p });
    } catch (e) {
      setSaved("Could not save price: " + (e as Error).message);
    }
  }

  async function add() {
    const v = entry.trim();
    if (!v) return;
    try {
      const note = await addNote(sym, v);
      setD((d) => ({ ...d, notes: [...d.notes, note] }));
      setEntry("");
    } catch (e) {
      setSaved("Could not add entry: " + (e as Error).message);
    }
  }

  async function del(id: string) {
    try {
      await deleteNote(id);
      setD((d) => ({ ...d, notes: d.notes.filter((x) => x.id !== id) }));
    } catch (e) {
      setSaved("Could not delete: " + (e as Error).message);
    }
  }

  async function remove() {
    try {
      await removeHolding(sym);
      await reload();
      onClose();
    } catch (e) {
      setSaved("Could not remove: " + (e as Error).message);
    }
  }

  return (
    <>
      <div id="scrim" onClick={close} />
      <aside id="drawer" aria-label="Stock details">
        <div className="dh">
          <div className="row">
            <div>
              <h2>{sym}</h2>
              {D.companies[sym]?.name && <span className="small">{D.companies[sym].name}</span>}
            </div>
            <button type="button" ref={closeRef} onClick={close} style={{ borderColor: "currentColor" }}>
              Close
            </button>
          </div>
          <div className="row">
            <label htmlFor="dStage" style={{ margin: 0 }}>
              Stage
            </label>
            <select id="dStage" value={idea.stage} onChange={(e) => upIdea({ stage: e.target.value as Idea["stage"] })}>
              {STAGES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <dl className="dstats">
            {stats.map(([a, b]) => (
              <div key={a}>
                <dt>{a}</dt>
                <dd>{b}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="db">
          <div className="g2">
            {r && (
              <div>
                <label htmlFor="dLtp">Current price</label>
                <input id="dLtp" type="number" step="any" min="0" defaultValue={r.ltp} onBlur={(e) => changePrice(e.target.value)} />
                <p className="small mut" style={{ margin: "4px 0 0" }}>
                  {priceNote(r.ltpSource, r.ltpAt)}
                </p>
              </div>
            )}
            <div>
              <label htmlFor="dSector">Sector</label>
              <input
                id="dSector"
                value={idea.sector ?? ""}
                placeholder={D.holdings[sym]?.sector || D.companies[sym]?.sector || "e.g. Private banks"}
                list="secList"
                onChange={(e) => upIdea({ sector: e.target.value.trim() ? e.target.value : null })}
              />
            </div>
          </div>
          <datalist id="secList">
            {sectors.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <div>
            <label htmlFor="dThesis">Why I own it</label>
            <textarea
              id="dThesis"
              value={th.thesis}
              placeholder="The business, the edge, what the market is missing, the numbers that matter"
              onChange={(e) => upTh({ thesis: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="dExit">What would make me sell</label>
            <textarea
              id="dExit"
              style={{ minHeight: 72 }}
              value={th.exit_trigger}
              placeholder="Thesis breakers, valuation limit, technical level"
              onChange={(e) => upTh({ exit_trigger: e.target.value })}
            />
          </div>
          <div className="g2">
            <div>
              <label htmlFor="dTarget">Target price</label>
              <input id="dTarget" type="number" step="any" min="0" defaultValue={th.target_price ?? ""} onChange={(e) => upTh({ target_price: n(e.target.value) })} />
            </div>
            <div>
              <label htmlFor="dStop">Stop or review level</label>
              <input id="dStop" type="number" step="any" min="0" defaultValue={th.stop_price ?? ""} onChange={(e) => upTh({ stop_price: n(e.target.value) })} />
            </div>
            <div>
              <label htmlFor="dReview">Next review</label>
              <input id="dReview" type="date" value={idea.review_date ?? ""} onChange={(e) => upIdea({ review_date: e.target.value || null })} />
            </div>
          </div>
          <div>
            <label id="convL">Conviction</label>
            <div className="conv" role="group" aria-labelledby="convL">
              {[1, 2, 3, 4, 5].map((c) => (
                <button key={c} type="button" aria-pressed={idea.conviction === c} onClick={() => upIdea({ conviction: idea.conviction === c ? null : c })}>
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="dTags">Tags</label>
            <input
              id="dTags"
              defaultValue={idea.tags.join(", ")}
              placeholder="e.g. compounder, turnaround, capex cycle"
              onChange={(e) =>
                upIdea({
                  tags: e.target.value
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                })
              }
            />
          </div>
          <p className="saved" aria-live="polite">
            {saved}
          </p>
          <div>
            <h3>Journal</h3>
            <p className="small mut">Dated notes: results, concalls, why you added or trimmed.</p>
            <textarea style={{ minHeight: 72 }} value={entry} onChange={(e) => setEntry(e.target.value)} placeholder="What happened and what it means for the thesis" aria-label="New journal entry" />
            <div className="btns" style={{ marginTop: 8 }}>
              <button type="button" className="solid" onClick={add}>
                Add entry
              </button>
            </div>
            <div className="journal" style={{ marginTop: 12 }}>
              {journal.length ? (
                journal.map((e) => (
                  <div className="entry" key={e.id}>
                    <div className="meta">
                      <span>{fmtDate(e.created_at)}</span>
                      <button type="button" className="link" style={{ minHeight: 28 }} onClick={() => del(e.id)}>
                        Delete
                      </button>
                    </div>
                    <p>{e.body}</p>
                  </div>
                ))
              ) : (
                <p className="small mut">No entries yet.</p>
              )}
            </div>
          </div>
          {trades.length > 0 && (
            <div>
              <h3>Trades</h3>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Side</th>
                      <th className="num">Qty</th>
                      <th className="num">Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trades.slice(0, 60).map((t) => (
                      <tr key={t.id} style={{ cursor: "default" }}>
                        <td>{fmtDate(t.d)}</td>
                        <td>{t.b > 0 ? "Buy" : "Sell"}</td>
                        <td className="num">{int(t.q)}</td>
                        <td className="num">{rs2(t.p)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {trades.length > 60 && <p className="small mut">Latest 60 of {trades.length}.</p>}
            </div>
          )}
          {D.holdings[sym] && (
            <div>
              <button type="button" className="link" onClick={remove}>
                Remove from holdings
              </button>
              <span className="small mut"> Keeps your notes.</span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

function priceNote(src: string | null, at: string | null) {
  const when = at ? " on " + fmtDate(at) : "";
  switch (src) {
    case "nse_bhavcopy":
      return "NSE close" + when;
    case "holdings_file":
      return "From your holdings file" + when;
    case "manual":
      return "Set by hand" + when;
    case "last_trade":
      return "Last trade price" + when;
    default:
      return "";
  }
}
