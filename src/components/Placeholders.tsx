"use client";
import { STAGES } from "@/lib/types";
import { useDesk } from "./DeskProvider";

export function FunnelSoon() {
  const { D } = useDesk();
  const c: Record<string, number> = {};
  Object.values(D.ideas).forEach((i) => (c[i.stage] = (c[i.stage] || 0) + 1));
  const held = Object.keys(D.holdings).length;
  const staged = Object.values(D.ideas).filter((i) => i.stage !== "holding").length;
  return (
    <main>
      <section className="band hero">
        <div className="wrap soon">
          <div>
            <h1>Idea funnel</h1>
            <p>Coming in Phase 3: a kanban board from inbox, to research, to ready to buy, to owned, with a stage gate and a review date at each step.</p>
            {staged > 0 && <p className="callout">{staged} idea{staged === 1 ? "" : "s"} already staged.</p>}
            <p>You can already set a stage on any holding from its panel. Those stages carry into this view.</p>
          </div>
          <div className="funnel">
            {STAGES.filter(([k]) => k !== "rejected").map(([k, l], i) => (
              <div key={k} style={{ width: `${100 - i * 9}%` }}>
                <span>{l}</span>
                <span>{k === "holding" ? Math.max(c[k] || 0, held) : c[k] || 0}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}

export function NotesSoon() {
  const { D } = useDesk();
  const t = Object.values(D.theses).filter((x) => x.thesis.trim()).length;
  const j = D.notes.filter((n) => n.kind === "journal").length;
  return (
    <main>
      <section className="band pink">
        <div className="wrap soon">
          <div>
            <h1>Research notes</h1>
            <p>Coming in Phase 4: a home for your notebook learnings, split into technical and fundamental, tagged to stocks, sectors and concepts, and searchable.</p>
            <p className="callout">
              {t} thesis note{t === 1 ? "" : "s"} and {j} journal entr{j === 1 ? "y" : "ies"} so far.
            </p>
          </div>
          <div className="small">
            <p>Theses and journal entries are already stored in the notes and theses tables the notes module will read, so nothing needs to be moved later.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
