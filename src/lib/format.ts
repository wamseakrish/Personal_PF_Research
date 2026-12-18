const fi = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const f2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const int = (n: number) => fi.format(n);
export const rs = (n: number) => (n < 0 ? "−" : "") + "₹" + fi.format(Math.abs(n));
export const rs2 = (n: number) => (n < 0 ? "−" : "") + "₹" + f2.format(Math.abs(n));
export const signed = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + "₹" + fi.format(Math.abs(n));
/** Indian short form: ₹12.34 L, ₹1.20 Cr */
export const big = (n: number) => {
  const a = Math.abs(n);
  const t = a >= 1e7 ? f2.format(a / 1e7) + " Cr" : a >= 1e5 ? f2.format(a / 1e5) + " L" : fi.format(a);
  return (n < 0 ? "−" : "") + "₹" + t;
};
export const pct = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(2) + "%";
export const tone = (n: number) => (n > 0 ? "gain" : n < 0 ? "loss" : "");

const pad = (n: number) => String(n).padStart(2, "0");
export const todayISO = () => {
  const d = new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
};
export const fmtDate = (s: string | null | undefined) => {
  if (!s) return "";
  const d = new Date(s.length === 10 ? s + "T00:00" : s);
  return isNaN(d.getTime()) ? s : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};
