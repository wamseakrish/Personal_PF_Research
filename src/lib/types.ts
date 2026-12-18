export const STAGES = [
  ["watch", "Watching"],
  ["research", "Researching"],
  ["ready", "Ready to buy"],
  ["holding", "Holding"],
  ["exited", "Exited"],
  ["rejected", "Rejected"],
] as const;
export type Stage = (typeof STAGES)[number][0];

export type Holding = {
  symbol: string;
  isin: string | null;
  qty: number;
  avg_cost: number;
  ltp: number | null;
  ltp_at: string | null;
  ltp_source: string | null;
  sector: string | null;
  source: string;
  as_of: string | null;
  updated_at?: string;
};

export type Trade = {
  id: string;
  trade_date: string;
  exec_time: string | null;
  symbol: string;
  side: 1 | -1;
  qty: number;
  price: number;
  exchange: string | null;
};

export type Idea = {
  symbol: string;
  stage: Stage;
  sector: string | null;
  conviction: number | null;
  review_date: string | null;
  tags: string[];
  price_override: number | null;
};

export type Thesis = {
  symbol: string;
  thesis: string;
  exit_trigger: string;
  target_price: number | null;
  stop_price: number | null;
  updated_at?: string;
};

export type Note = {
  id: string;
  symbol: string | null;
  kind: string;
  body: string;
  created_at: string;
};

export type Company = {
  symbol: string;
  name: string | null;
  isin: string | null;
  sector: string | null;
  industry: string | null;
};

export type ImportLog = {
  id: string;
  created_at: string;
  files: string[];
  holdings_count: number;
  trades_count: number;
};

export type JobRun = { job: string; ran_at: string; ok: boolean; detail: string | null };

export type DeskData = {
  holdings: Record<string, Holding>;
  trades: Trade[];
  ideas: Record<string, Idea>;
  theses: Record<string, Thesis>;
  notes: Note[];
  companies: Record<string, Company>;
  imports: ImportLog[];
  jobs: JobRun[];
};

export const emptyDesk = (): DeskData => ({
  holdings: {},
  trades: [],
  ideas: {},
  theses: {},
  notes: [],
  companies: {},
  imports: [],
  jobs: [],
});
