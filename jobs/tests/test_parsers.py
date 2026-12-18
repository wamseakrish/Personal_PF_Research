from jobs.company_master import parse_equity_list
from jobs.holding_prices import parse_closes

EQUITY_L = b"""SYMBOL,NAME OF COMPANY, SERIES, DATE OF LISTING, PAID UP VALUE, MARKET LOT, ISIN NUMBER, FACE VALUE
20MICRONS,20 Microns Limited,EQ,06-OCT-2008,5,1,INE144J01027,5
HDFCBANK,HDFC Bank Limited,EQ,08-NOV-1995,1,1,INE040A01034,1
"""

BHAV = b"""SYMBOL, SERIES, DATE1, PREV_CLOSE, OPEN_PRICE, HIGH_PRICE, LOW_PRICE, LAST_PRICE, CLOSE_PRICE, AVG_PRICE, TTL_TRD_QNTY, TURNOVER_LACS, NO_OF_TRADES, DELIV_QTY, DELIV_PER
HDFCBANK, EQ, 17-Dec-2026, 1730.10, 1731.00, 1745.00, 1725.50, 1738.00, 1738.50, 1736.12, 1234567, 21430.55, 98765, 700000, 56.70
HDFCBANK, N1, 17-Dec-2026, 100.00, 100.00, 100.00, 100.00, 100.00, 100.00, 100.00, 10, 0.01, 1, -, -
SMALLCO, BE, 17-Dec-2026, 50.00, 50.00, 51.00, 49.00, 50.50, 50.40, 50.10, 1000, 0.50, 20, 1000, 100.00
"""


def test_equity_list():
    rows = parse_equity_list(EQUITY_L)
    assert rows[1] == {
        "symbol": "HDFCBANK",
        "name": "HDFC Bank Limited",
        "series": "EQ",
        "listing_date": "1995-11-08",
        "face_value": 1.0,
        "isin": "INE040A01034",
        "source": "nse",
    }


def test_closes_keep_equity_series_only():
    c = parse_closes(BHAV)
    assert c["HDFCBANK"] == {"close": 1738.5, "date": "2026-12-17", "series": "EQ"}
    assert c["SMALLCO"]["close"] == 50.4
    assert len(c) == 2
