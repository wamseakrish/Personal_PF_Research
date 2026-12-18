"""Update the price of every holding from NSE's daily full bhavcopy (closing price).

Looks for the most recent published file in the last 7 days, so it also works
after holidays and when re-run the next morning.

Run: python -m jobs.holding_prices [YYYY-MM-DD]
"""
from __future__ import annotations

import sys
from datetime import date, datetime, timedelta, timezone

from . import nse
from .supa import Supa

IST = timezone(timedelta(hours=5, minutes=30))
SERIES = {"EQ", "BE", "BZ", "SM", "ST"}


def parse_closes(raw: bytes) -> dict[str, dict]:
    """symbol -> {close, date} for equity series. EQ wins over other series."""
    out: dict[str, dict] = {}
    for r in nse.rows(raw):
        sym, series = r.get("SYMBOL", "").upper(), r.get("SERIES", "").upper()
        if series not in SERIES:
            continue
        close = nse.to_float(r.get("CLOSE_PRICE", ""))
        if not close:
            continue
        if sym in out and series != "EQ":
            continue
        out[sym] = {"close": close, "date": nse.parse_nse_date(r.get("DATE1", "")), "series": series}
    return out


def latest_bhavcopy(s, start: date, days: int = 7) -> tuple[date, bytes]:
    for i in range(days):
        d = start - timedelta(days=i)
        if d.weekday() >= 5:
            continue
        try:
            return d, nse.fetch(s, nse.full_bhavcopy_url(d))
        except nse.NotPublished:
            continue
    raise RuntimeError(f"No full bhavcopy found in the {days} days up to {start}")


def main(argv: list[str]) -> int:
    db = Supa()
    try:
        start = date.fromisoformat(argv[0]) if argv else datetime.now(IST).date()
        holdings = db.select("holdings", "symbol")
        if not holdings:
            db.log_run("holding_prices", True, "No holdings to price")
            return 0
        d, raw = latest_bhavcopy(nse.session(), start)
        closes = parse_closes(raw)
        at = datetime.combine(d, datetime.min.time(), IST).replace(hour=15, minute=30).isoformat()
        priced, missing = 0, []
        for h in holdings:
            c = closes.get(h["symbol"])
            if not c:
                missing.append(h["symbol"])
                continue
            db.update("holdings", {"ltp": c["close"], "ltp_at": at, "ltp_source": "nse_bhavcopy"}, symbol=f"eq.{h['symbol']}")
            priced += 1
        msg = f"{d.isoformat()}: priced {priced} of {len(holdings)}" + (f"; not found on NSE: {', '.join(missing)}" if missing else "")
        print(msg)
        db.log_run("holding_prices", True, msg)
        return 0
    except Exception as e:
        print(f"holding_prices failed: {e}", file=sys.stderr)
        db.log_run("holding_prices", False, str(e))
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
