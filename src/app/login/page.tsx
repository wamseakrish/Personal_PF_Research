"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isConfigured, supabase } from "@/lib/supabase/client";

type Step = "loading" | "password" | "enroll" | "verify" | "unconfigured";

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>(() => (isConfigured() ? "loading" : "unconfigured"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [factorId, setFactorId] = useState("");
  const [qr, setQr] = useState<{ svg: string; secret: string } | null>(null);

  // Decide which step to show from the current session.
  async function next() {
    const db = supabase();
    const { data: aal } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!aal || aal.currentLevel === null) return setStep("password");
    if (aal.currentLevel === "aal2") return router.replace("/");
    const { data: f, error } = await db.auth.mfa.listFactors();
    if (error) throw error;
    const verified = f.totp.find((x) => x.status === "verified");
    if (verified) {
      setFactorId(verified.id);
      return setStep("verify");
    }
    // First login: enrol an authenticator app. Clear half-finished attempts first.
    for (const x of f.all.filter((x) => x.status === "unverified")) await db.auth.mfa.unenroll({ factorId: x.id });
    const { data: en, error: e2 } = await db.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator" });
    if (e2) throw e2;
    setFactorId(en.id);
    setQr({ svg: en.totp.qr_code, secret: en.totp.secret });
    setStep("enroll");
  }

  useEffect(() => {
    if (!isConfigured()) return;
    // Resolve the session after mount; next() sets state only after awaiting Supabase.
    Promise.resolve()
      .then(next)
      .catch((e: Error) => {
        setErr(e.message);
        setStep("password");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const { error } = await supabase().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setErr(error.message);
      setBusy(false);
      return;
    }
    try {
      await next();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const { error } = await supabase().auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) return setErr(error.message);
    router.replace("/");
  }

  async function signOut() {
    await supabase().auth.signOut();
    setCode("");
    setStep("password");
  }

  return (
    <main className="auth">
      <div className="box">
        <h1>Equity Desk</h1>
        {step === "loading" && <p className="mut">Checking your session…</p>}
        {step === "unconfigured" && (
          <p>
            This deployment has no Supabase keys yet. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> in
            Vercel, then redeploy. See docs/SETUP.md.
          </p>
        )}
        {step === "password" && (
          <form className="stack-sm" onSubmit={signIn}>
            <p className="mut small">Private desk. Sign in with your account.</p>
            <div>
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <label htmlFor="pw">Password</label>
              <input id="pw" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <button className="solid" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
        )}
        {step === "enroll" && qr && (
          <form className="stack-sm" onSubmit={verify}>
            <h2>Turn on 2-factor login</h2>
            <p className="small">Scan this with Google Authenticator, 1Password, Authy or similar, then enter the 6-digit code. You will need it every time you sign in.</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="qr" src={qr.svg} alt="QR code for your authenticator app" />
            <p className="small mut">
              Cannot scan? Enter this key by hand: <code>{qr.secret}</code>
            </p>
            <CodeInput code={code} setCode={setCode} />
            <button className="solid" disabled={busy}>
              {busy ? "Checking…" : "Turn on and continue"}
            </button>
          </form>
        )}
        {step === "verify" && (
          <form className="stack-sm" onSubmit={verify}>
            <p className="small">Enter the 6-digit code from your authenticator app.</p>
            <CodeInput code={code} setCode={setCode} />
            <button className="solid" disabled={busy}>
              {busy ? "Checking…" : "Continue"}
            </button>
            <button type="button" className="link" onClick={signOut}>
              Use a different account
            </button>
          </form>
        )}
        {err && (
          <p className="err" role="alert">
            {err}
          </p>
        )}
      </div>
    </main>
  );
}

function CodeInput({ code, setCode }: { code: string; setCode: (v: string) => void }) {
  return (
    <div>
      <label htmlFor="code">Code</label>
      <input
        id="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
        autoFocus
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
      />
    </div>
  );
}
