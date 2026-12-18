"use client";
import { useEffect, useRef, useState } from "react";
import { readZerodhaFile } from "@/lib/zerodha/read";
import type { HoldingRow, TradeRow } from "@/lib/zerodha/parse";
import { diffHoldings, type HoldingsDiff } from "@/lib/portfolio";
import { isLegacyBackup, saveImport, saveLegacyBackup, summariseLegacy } from "@/lib/desk";
import { fmtDate, rs } from "@/lib/format";
import { useDesk } from "./DeskProvider";

type Pending = {
  holdings: HoldingRow[] | null;
  diff: HoldingsDiff | null;
  trades: TradeRow[];
  dup: number;
  skipped: number;
  legacy: { data: Parameters<typeof saveLegacyBackup>[0]; name: string } | null;
  names: string[];
  errs: string[];
};

/** Parses dropped files, shows what will change, and saves only after you confirm. */
export function useImport() {
  const { D, reload, setStatus } = useDesk();
  const [pending, setPending] = useState<Pending | null>(null);

  async function handleFiles(files: File[]) {
    if (!files.length) return;
    const errs: string[] = [];
    const hold: HoldingRow[][] = [];
    const tr: { rows: TradeRow[]; skipped: number }[] = [];
    let legacy: Pending["legacy"] = null;
    const names: string[] = [];
    for (const f of files) {
      try {
        if (/\.json$/i.test(f.name)) {
          const o = JSON.parse(await f.text());
          if (!isLegacyBackup(o)) throw new Error(f.name + " is not an Equity desk prototype backup");
          legacy = { data: o, name: f.name };
        } else {
          const p = await readZerodhaFile(f);
          if (p.type === "holdings") hold.push(p.rows);
          else tr.push(p);
        }
        names.push(f.name);
      } catch (e) {
        errs.push((e as Error).message);
      }
    }
    let holdings: HoldingRow[] | null = null;
    let diff: HoldingsDiff | null = null;
    if (hold.length) {
      const bySym = new Map<string, HoldingRow>();
      hold.flat().forEach((r) => bySym.set(r.sym, r));
      holdings = [...bySym.values()];
      diff = diffHoldings(D.holdings, holdings);
    }
    const seen = new Set(D.trades.map((t) => t.id));
    const trades: TradeRow[] = [];
    let dup = 0;
    tr.forEach((t) =>
      t.rows.forEach((r) => {
        if (seen.has(r.id)) dup++;
        else {
          seen.add(r.id);
          trades.push(r);
        }
      }),
    );
    setPending({ holdings, diff, trades, dup, skipped: tr.reduce((a, t) => a + t.skipped, 0), legacy, names, errs });
  }

  async function commit() {
    const p = pending;
    setPending(null);
    if (!p) return;
    setStatus("Saving…");
    try {
      if (p.legacy) await saveLegacyBackup(p.legacy.data, p.legacy.name);
      if (p.holdings || p.trades.length) await saveImport({ holdings: p.holdings, trades: p.trades, files: p.names.filter((n) => n !== p.legacy?.name) });
      await reload();
      setStatus("Saved.");
      setTimeout(() => setStatus(""), 2500);
    } catch (e) {
      setStatus("Could not save the import: " + (e as Error).message);
    }
  }

  const dialog = pending ? <ImportDialog p={pending} onSave={commit} onCancel={() => setPending(null)} /> : null;
  return { handleFiles, dialog };
}

function ImportDialog({ p, onSave, onCancel }: { p: Pending; onSave: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onCancel]);
  const ok = !!(p.holdings || p.trades.length || p.legacy);
  const ds = p.trades.map((t) => t.d).sort();
  const L = p.legacy ? summariseLegacy(p.legacy.data) : null;
  return (
    <div id="modal" className="on" role="dialog" aria-modal="true" aria-labelledby="mTitle">
      <div className="box">
        <h2 id="mTitle">Check this import</h2>
        {L && (
          <>
            <h3 style={{ marginTop: 16 }}>Prototype backup</h3>
            <p>
              {L.holdings} holdings, {L.ideas} stock notes, {L.journal} journal entries and {L.trades} trades. These are merged into what is saved;
              nothing is deleted.
            </p>
          </>
        )}
        {p.holdings && p.diff && (
          <>
            <h3 style={{ marginTop: 16 }}>Holdings: {p.holdings.length} stocks</h3>
            <p>
              Invested {rs(p.diff.inv)}, current value {rs(p.diff.val)}.
            </p>
            <ul className="small">
              {p.diff.added.length > 0 && <li>New: {p.diff.added.join(", ")}</li>}
              {p.diff.changed.length > 0 && <li>Quantity or average changed: {p.diff.changed.join(", ")}</li>}
              {p.diff.removed.length > 0 && <li>No longer in the file, will be removed: {p.diff.removed.join(", ")}</li>}
              <li>Prices updated for all {p.holdings.length}.</li>
            </ul>
            <p className="small mut">Compare the totals with Console before saving. Pledged and discrepant quantities are added to available quantity.</p>
          </>
        )}
        {(p.trades.length > 0 || p.dup > 0 || p.skipped > 0) && (
          <>
            <h3 style={{ marginTop: 16 }}>Tradebook: {p.trades.length} new trades</h3>
            <p>
              {p.trades.length > 0 &&
                `From ${fmtDate(ds[0])} to ${fmtDate(ds[ds.length - 1])}, across ${new Set(p.trades.map((t) => t.s)).size} stocks. `}
              {p.dup > 0 && `${p.dup} already imported, skipped. `}
              {p.skipped > 0 && `${p.skipped} non-equity or blank rows skipped.`}
            </p>
          </>
        )}
        {p.errs.length > 0 && (
          <p className="loss small">
            {p.errs.map((e) => (
              <span key={e}>
                {e}
                <br />
              </span>
            ))}
          </p>
        )}
        <div className="btns">
          {ok && (
            <button type="button" className="solid" onClick={onSave} ref={ref}>
              Save import
            </button>
          )}
          <button type="button" onClick={onCancel} ref={ok ? undefined : ref}>
            {ok ? "Cancel" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}
