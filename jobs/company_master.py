"""Refresh the companies table from NSE's list of listed equities (EQUITY_L.csv).

Run: python -m jobs.company_master   (needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY)
"""
from __future__ import annotations

import sys

from . import nse
from .supa import Supa


def parse_equity_list(raw: bytes) -> list[dict]:
    out = []
    for r in nse.rows(raw):
        sym = r.get("SYMBOL", "").upper()
        if not sym:
            continue
        out.append(
            {
                "symbol": sym,
                "name": r.get("NAME OF COMPANY") or None,
                "series": r.get("SERIES") or None,
                "listing_date": nse.parse_nse_date(r.get("DATE OF LISTING", "")),
                "face_value": nse.to_float(r.get("FACE VALUE", "")),
                "isin": r.get("ISIN NUMBER") or None,
                "source": "nse",
            }
        )
    return out


def main() -> int:
    db = Supa()
    try:
        raw = nse.fetch(nse.session(), nse.EQUITY_LIST_URL)
        rows = parse_equity_list(raw)
        if len(rows) < 500:
            raise RuntimeError(f"Only {len(rows)} rows in EQUITY_L.csv; refusing to update")
        n = db.upsert("companies", rows, on_conflict="symbol")
        msg = f"{n} companies upserted"
        print(msg)
        db.log_run("company_master", True, msg)
        return 0
    except Exception as e:
        print(f"company_master failed: {e}", file=sys.stderr)
        db.log_run("company_master", False, str(e))
        return 1


if __name__ == "__main__":
    sys.exit(main())
