"""Tiny Supabase REST client for the jobs. Uses the service-role (secret) key,
which bypasses row-level security, so it must only ever live in GitHub secrets."""
from __future__ import annotations

import json
import os
from typing import Any, Iterable

import requests


class Supa:
    def __init__(self, url: str | None = None, key: str | None = None):
        self.url = (url or os.environ["SUPABASE_URL"]).rstrip("/") + "/rest/v1"
        key = key or os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        self.h = {"apikey": key, "Content-Type": "application/json"}
        # Legacy service_role keys are JWTs and go in Authorization too.
        # New sb_secret_ keys must only be sent as apikey.
        if key.startswith("eyJ"):
            self.h["Authorization"] = f"Bearer {key}"
        self.s = requests.Session()

    def _check(self, r: requests.Response) -> requests.Response:
        if r.status_code >= 300:
            raise RuntimeError(f"Supabase {r.request.method} {r.url} -> {r.status_code}: {r.text[:500]}")
        return r

    def select(self, table: str, columns: str = "*", **filters: str) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        step = 1000
        start = 0
        while True:
            params = {"select": columns, **filters}
            h = {**self.h, "Range-Unit": "items", "Range": f"{start}-{start + step - 1}"}
            data = self._check(self.s.get(f"{self.url}/{table}", params=params, headers=h, timeout=60)).json()
            out.extend(data)
            if len(data) < step:
                return out
            start += step

    def upsert(self, table: str, rows: Iterable[dict[str, Any]], on_conflict: str, chunk: int = 500) -> int:
        rows = list(rows)
        h = {**self.h, "Prefer": "resolution=merge-duplicates,return=minimal"}
        for i in range(0, len(rows), chunk):
            self._check(
                self.s.post(f"{self.url}/{table}", params={"on_conflict": on_conflict}, headers=h, data=json.dumps(rows[i : i + chunk]), timeout=120)
            )
        return len(rows)

    def update(self, table: str, values: dict[str, Any], **filters: str) -> None:
        h = {**self.h, "Prefer": "return=minimal"}
        self._check(self.s.patch(f"{self.url}/{table}", params=filters, headers=h, data=json.dumps(values), timeout=60))

    def log_run(self, job: str, ok: bool, detail: str) -> None:
        h = {**self.h, "Prefer": "return=minimal"}
        try:
            self._check(self.s.post(f"{self.url}/job_runs", headers=h, data=json.dumps({"job": job, "ok": ok, "detail": detail[:2000]}), timeout=30))
        except Exception as e:  # never hide the real error behind a logging failure
            print(f"(could not log run: {e})")
