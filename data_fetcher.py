"""Data loading utilities for OHLCV candles."""

from __future__ import annotations

import csv
import json
import math
import os
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional


Row = Dict[str, Any]


class DataFetcher:
    """Loads OHLCV data from local JSON/CSV, with synthetic fallback."""

    def __init__(self, source: Optional[Dict[str, Any]] = None):
        self.source = source or {}

    def load_data(self) -> List[Row]:
        path = self.source.get("path")
        if path:
            if not os.path.exists(path):
                raise FileNotFoundError(f"Data file not found: {path}")
            ext = os.path.splitext(path)[1].lower()
            if ext == ".csv":
                rows = self._load_csv(path)
            elif ext == ".json":
                rows = self._load_json(path)
            else:
                raise ValueError("Unsupported data format. Use .csv or .json")
            if not rows:
                raise ValueError("Loaded data file is empty")
            return rows

        # Fully offline fallback so the app remains usable without internet.
        return self._synthetic_data(
            candles=int(self.source.get("candles", 500)),
            start_price=float(self.source.get("startPrice", 100.0)),
        )

    def _normalize_row(self, row: Dict[str, Any]) -> Row:
        key_map = {
            "timestamp": ["timestamp", "time", "date", "datetime"],
            "open": ["open", "o"],
            "high": ["high", "h"],
            "low": ["low", "l"],
            "close": ["close", "c"],
            "volume": ["volume", "v", "vol"],
        }

        normalized: Row = {}
        for target, aliases in key_map.items():
            value = None
            for alias in aliases:
                if alias in row:
                    value = row[alias]
                    break
            if target == "timestamp":
                if value is None:
                    raise ValueError("Missing timestamp field")
                normalized[target] = str(value)
            elif target == "volume":
                normalized[target] = float(value or 0.0)
            else:
                if value is None:
                    raise ValueError(f"Missing price field: {target}")
                normalized[target] = float(value)

        return normalized

    def _load_csv(self, path: str) -> List[Row]:
        rows: List[Row] = []
        with open(path, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                rows.append(self._normalize_row(row))
        return rows

    def _load_json(self, path: str) -> List[Row]:
        with open(path, "r", encoding="utf-8") as f:
            content = json.load(f)

        if isinstance(content, dict) and "data" in content:
            content = content["data"]
        if not isinstance(content, list):
            raise ValueError("JSON must be a list of candle objects or {'data': [...]} ")

        return [self._normalize_row(item) for item in content]

    def _synthetic_data(self, candles: int, start_price: float) -> List[Row]:
        rows: List[Row] = []
        now = datetime.utcnow() - timedelta(minutes=candles)
        price = start_price

        for i in range(candles):
            wave = math.sin(i / 13.0) * 1.4 + math.cos(i / 31.0) * 0.9
            drift = 0.03
            close = max(1.0, price + wave + drift)
            high = max(price, close) + abs(math.sin(i / 5.0)) * 0.7
            low = min(price, close) - abs(math.cos(i / 6.0)) * 0.7
            open_price = price
            volume = 100 + abs(math.sin(i / 7.0) * 60)

            rows.append(
                {
                    "timestamp": (now + timedelta(minutes=i)).isoformat() + "Z",
                    "open": round(open_price, 6),
                    "high": round(high, 6),
                    "low": round(max(0.1, low), 6),
                    "close": round(close, 6),
                    "volume": round(volume, 6),
                }
            )
            price = close

        return rows
