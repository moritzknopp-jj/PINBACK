"""Report generation and export helpers."""

from __future__ import annotations

import csv
import json
import os
from typing import Any, Dict, List


class ReportGenerator:
    def __init__(self, trades: List[Dict[str, Any]], metrics: Dict[str, Any], equity_curve: List[Dict[str, Any]]):
        self.trades = trades
        self.metrics = metrics
        self.equity_curve = equity_curve

    def generate(self) -> Dict[str, Any]:
        return {
            "trades": self.trades,
            "metrics": self.metrics,
            "equity_curve": self.equity_curve,
        }

    @staticmethod
    def save_json(path: str, data: Dict[str, Any]) -> None:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)

    @staticmethod
    def save_csv(path: str, rows: List[Dict[str, Any]]) -> None:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if not rows:
            with open(path, "w", encoding="utf-8") as f:
                f.write("")
            return
        with open(path, "w", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            writer.writeheader()
            writer.writerows(rows)

    @staticmethod
    def save_equity_svg(path: str, equity_curve: List[Dict[str, Any]]) -> None:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        width = 900
        height = 260
        pad = 24

        values = [float(p["equity"]) for p in equity_curve] or [0.0]
        min_v = min(values)
        max_v = max(values)
        spread = max(max_v - min_v, 1e-9)

        points = []
        for i, v in enumerate(values):
            x = pad + (i / max(len(values) - 1, 1)) * (width - 2 * pad)
            y = height - pad - ((v - min_v) / spread) * (height - 2 * pad)
            points.append(f"{x:.2f},{y:.2f}")

        polyline = " ".join(points)
        svg = f"""<svg xmlns='http://www.w3.org/2000/svg' width='{width}' height='{height}' viewBox='0 0 {width} {height}'>
<rect width='100%' height='100%' fill='#0B0B0B'/>
<polyline fill='none' stroke='#00FF88' stroke-width='2.5' points='{polyline}'/>
<text x='{pad}' y='{pad}' fill='#FFFFFF' font-family='Segoe UI, Arial' font-size='12'>Equity Curve</text>
</svg>"""
        with open(path, "w", encoding="utf-8") as f:
            f.write(svg)
