"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { isConfigured, supabase } from "@/lib/supabase/client";
import { loadDesk } from "@/lib/desk";
import { emptyDesk, type DeskData } from "@/lib/types";

type Ctx = {
  D: DeskData;
  setD: React.Dispatch<React.SetStateAction<DeskData>>;
  reload: () => Promise<void>;
  status: string;
  setStatus: (s: string) => void;
};
const DeskCtx = createContext<Ctx | null>(null);
export const useDesk = () => {
  const c = useContext(DeskCtx);
  if (!c) throw new Error("useDesk outside DeskProvider");
  return c;
};

const TABS = [
  ["/", "Portfolio"],
  ["/funnel", "Idea funnel"],
  ["/notes", "Research notes"],
] as const;

export function DeskProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [D, setD] = useState<DeskData>(emptyDesk);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState("");

  const reload = useCallback(async () => {
    try {
      setD(await loadDesk());
    } catch (e) {
      setStatus("Could not load your data: " + (e as Error).message);
    }
  }, []);

  useEffect(() => {
    (async () => {
      if (!isConfigured()) {
        router.replace("/login");
        return;
      }
      const { data } = await supabase().auth.mfa.getAuthenticatorAssuranceLevel();
      if (data?.currentLevel !== "aal2") {
        router.replace("/login");
        return;
      }
      await reload();
      setReady(true);
    })().catch((e) => setStatus((e as Error).message));
  }, [reload, router]);

  async function signOut() {
    await supabase().auth.signOut();
    router.replace("/login");
  }

  const value = useMemo(() => ({ D, setD, reload, status, setStatus }), [D, reload, status]);

  return (
    <DeskCtx.Provider value={value}>
      <div className="band" style={{ paddingBlock: 0 }}>
        <header className="top wrap">
          <span className="brand">Equity Desk</span>
          <nav className="tabs" aria-label="Sections">
            {TABS.map(([href, label]) => (
              <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <div className="navx">
            <button type="button" className="link" onClick={signOut}>
              Sign out
            </button>
          </div>
          <div id="status" role="status">
            {status}
          </div>
        </header>
      </div>
      {ready ? children : <p className="loading">Loading your desk…</p>}
    </DeskCtx.Provider>
  );
}
