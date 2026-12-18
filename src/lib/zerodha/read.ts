// Browser-side: turn a dropped File into parsed holdings or trades.
import { csv, detect, parseHoldings, parseTrades, type HoldingRow, type Row, type TradeRow } from "./parse";

export type ParsedFile =
  | { type: "holdings"; rows: HoldingRow[]; name: string }
  | { type: "trades"; rows: TradeRow[]; skipped: number; name: string };

export async function readZerodhaFile(f: File): Promise<ParsedFile> {
  let rows: Row[] = [];
  if (/\.xlsx$/i.test(f.name)) {
    const { default: readExcelFile } = await import("read-excel-file/browser");
    const sheets = (await readExcelFile(f)) as { sheet: string; data: Row[] }[];
    rows = sheets.find((s) => detect(s.data))?.data ?? [];
  } else if (/\.xls$/i.test(f.name)) {
    throw new Error(f.name + " is an old .xls file. Download CSV or XLSX from Console instead.");
  } else {
    rows = csv(await f.text());
  }
  const d = detect(rows);
  if (!d) throw new Error(f.name + " does not look like a Zerodha holdings or tradebook export");
  return d.type === "holdings"
    ? { type: "holdings", rows: parseHoldings(rows, d), name: f.name }
    : { type: "trades", ...parseTrades(rows, d), name: f.name };
}
