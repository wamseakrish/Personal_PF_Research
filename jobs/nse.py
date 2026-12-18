"""Fetch files from NSE archives.

NSE blocks plain scripted requests, so we send browser-like headers and visit
the home page first to pick up cookies. Archive files are more reliable than
the live JSON APIs. Personal, non-commercial use only; do not republish.
"""
from __future__ import annotations

import csv
import io
import time
from datetime import date, datetime

import requests

HOME = "https://www.nseindia.com/"
ARCHIVES = "https://nsearchives.nseindia.com"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,text/csv,*/*;q=0.8",
    "Accept-Language": "en-IN,en;q=0.9",
    "Referer": HOME,
}


class NotPublished(Exception):
    """The file for that date does not exist (holiday, weekend, or not yet out)."""


def session() -> requests.Session:
    s = requests.Session()
    s.headers.update(HEADERS)
    try:
        s.get(HOME, timeout=20)
    except requests.RequestException:
        pass  # archives often work without the cookie; carry on
    return s


def fetch(s: requests.Session, url: str, tries: int = 4) -> bytes:
    last: Exception | None = None
    for i in range(tries):
        try:
            r = s.get(url, timeout=60)
            if r.status_code == 404:
                raise NotPublished(url)
            r.raise_for_status()
            if b"<html" in r.content[:200].lower():
                raise requests.HTTPError("Got an HTML page instead of a file (blocked?)")
            return r.content
        except NotPublished:
            raise
        except requests.RequestException as e:
            last = e
            time.sleep(2 * (i + 1))
    raise RuntimeError(f"Could not download {url}: {last}")


def rows(raw: bytes) -> list[dict[str, str]]:
    """CSV rows with header names and values stripped of the padding NSE uses."""
    text = raw.decode("utf-8-sig", errors="replace")
    reader = csv.reader(io.StringIO(text))
    header = [h.strip().upper() for h in next(reader, [])]
    out = []
    for r in reader:
        if not any(c.strip() for c in r):
            continue
        out.append({header[i]: (r[i].strip() if i < len(r) else "") for i in range(len(header))})
    return out


def full_bhavcopy_url(d: date) -> str:
    return f"{ARCHIVES}/products/content/sec_bhavdata_full_{d:%d%m%Y}.csv"


EQUITY_LIST_URL = f"{ARCHIVES}/content/equities/EQUITY_L.csv"


def parse_nse_date(s: str) -> str | None:
    s = (s or "").strip()
    for fmt in ("%d-%b-%Y", "%d-%m-%Y", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def to_float(s: str) -> float | None:
    try:
        v = float(str(s).replace(",", "").strip())
    except ValueError:
        return None
    return v
