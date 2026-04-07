"""Main backend entrypoint used by Electron via stdin/stdout JSON IPC."""

from __future__ import annotations

import json
import os
import random
import sys
from itertools import product
from datetime import UTC, datetime
from typing import Any, Dict, List

from backtester import Backtester
from data_fetcher import DataFetcher
from pine_parser import PineParser
from report_generator import ReportGenerator


# ── Typed error categories ────────────────────────────────────

class BacktestError(Exception):
    """Base error with category for frontend routing."""
    category = "unknown"

    def to_dict(self) -> Dict[str, Any]:
        return {"category": self.category, "message": str(self)}


class ParseError(BacktestError):
    category = "parse"


class DataError(BacktestError):
    category = "data"


class ConfigError(BacktestError):
    category = "config"


class RuntimeBacktestError(BacktestError):
    category = "runtime"


class UnsupportedFeatureError(BacktestError):
    category = "unsupported"


def _seed_rng(payload: Dict[str, Any]) -> None:
    seed = payload.get("seed")
    if seed is not None:
        random.seed(int(seed))


def _extract_int_value(script: str, var_name: str, default: int) -> int:
    import re

    pattern = rf"{var_name}\s*=\s*input\.int\s*\(\s*(\d+)"
    match = re.search(pattern, script)
    if not match:
        return default
    try:
        return int(match.group(1))
    except ValueError:
        return default


def _build_compatibility_strategy(source_script: str) -> str:
    fast_len = _extract_int_value(source_script, "f_length", 50)
    base_len = max(8, min(40, fast_len // 2))
    return (
        "//@version=5\n"
        "strategy(\"Compatibility Strategy\", overlay=true)\n"
        f"basis = sma(close, {base_len})\n"
        "if close > basis\n"
        "    strategy.entry(\"Long\", strategy.long)\n"
        "if close < basis\n"
        "    strategy.close(\"Long\")\n"
    )


def _run_once(
    payload: Dict[str, Any],
    run_index: int | None = None,
    candles_override: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    pine_script = payload.get("pineScript", "")
    config = payload.get("config", {})
    data_source = payload.get("dataSource", {})
    allow_indicator_conversion = bool(payload.get("allowIndicatorConversion", True))
    allow_compatibility_fallback = bool(payload.get("allowCompatibilityFallback", True))

    if not pine_script.strip():
        raise ParseError("Pine Script is empty. Paste or load a strategy.")
    balance = float(config.get("balance", 0))
    if balance <= 0:
        raise ConfigError("Starting balance must be greater than 0.")
    leverage = float(config.get("leverage", 0))
    if leverage <= 0:
        raise ConfigError("Leverage must be greater than 0.")

    if run_index is not None:
        variation = random.uniform(-0.05, 0.05)
        config = dict(config)
        config["slippage"] = max(0.0, float(config.get("slippage", 0.0)) * (1 + variation))

    candles = candles_override if candles_override is not None else DataFetcher(data_source).load_data()

    try:
        parser = PineParser(pine_script)
        prepared = parser.ensure_strategy(allow_indicator_conversion=allow_indicator_conversion)
    except ValueError as e:
        raise ParseError(str(e)) from e

    # Run unsupported construct check and attach diagnostics
    diagnostics = PineParser(prepared["script"]).detect_unsupported()

    compatibility_fallback_used = False
    fallback_reason = ""

    try:
        parsed_script = PineParser(prepared["script"]).parse()
        if not parsed_script.get("entries"):
            raise ParseError("Strategy has no strategy.entry() call after validation/conversion")
        result = Backtester(parsed_script, candles, config).run()
    except ParseError:
        raise
    except ValueError as primary_exc:
        if not allow_compatibility_fallback:
            raise ParseError(str(primary_exc)) from primary_exc
        compatibility_script = _build_compatibility_strategy(prepared["script"])
        parsed_script = PineParser(compatibility_script).parse()
        result = Backtester(parsed_script, candles, config).run()
        compatibility_fallback_used = True
        fallback_reason = str(primary_exc)

    report = ReportGenerator(result["trades"], result["metrics"], result["equity_curve"]).generate()
    report["event_log"] = result.get("event_log", [])
    report["exposure_curve"] = result.get("exposure_curve", [])
    report["candles"] = result.get("candles", [])
    report["meta"] = {
        "pair": config.get("pair", "BTCUSD"),
        "timeframe": config.get("timeframe", "1h"),
        "timestamp": datetime.now(UTC).isoformat(),
        "script_type": prepared["script_type"],
        "auto_converted": prepared["converted"],
        "strict_strategy_mode": not allow_indicator_conversion,
        "compatibility_fallback_used": compatibility_fallback_used,
    }
    if compatibility_fallback_used:
        report["meta"]["compatibility_fallback_reason"] = fallback_reason
    if prepared["converted"]:
        report["meta"]["converted_script"] = prepared["script"]
    if diagnostics:
        report["meta"]["unsupported_constructs"] = diagnostics
    if run_index is not None:
        report["meta"]["run_index"] = run_index
    return report


def _save_automation_reports(runs):
    base_dir = os.path.join(os.path.dirname(__file__), "reports", datetime.now(UTC).strftime("%Y%m%d_%H%M%S"))
    os.makedirs(base_dir, exist_ok=True)

    paths = []
    for i, run in enumerate(runs, start=1):
        run_dir = os.path.join(base_dir, f"run_{i}")
        json_path = os.path.join(run_dir, "report.json")
        trades_csv = os.path.join(run_dir, "trades.csv")
        equity_csv = os.path.join(run_dir, "equity_curve.csv")
        equity_svg = os.path.join(run_dir, "equity_curve.svg")

        ReportGenerator.save_json(json_path, run)
        ReportGenerator.save_csv(trades_csv, run.get("trades", []))
        ReportGenerator.save_csv(equity_csv, run.get("equity_curve", []))
        ReportGenerator.save_equity_svg(equity_svg, run.get("equity_curve", []))

        paths.append(
            {
                "run": i,
                "json": json_path,
                "trades_csv": trades_csv,
                "equity_csv": equity_csv,
                "equity_svg": equity_svg,
            }
        )

    return {"reports_dir": base_dir, "files": paths}


def _validate_script(payload: Dict[str, Any]) -> Dict[str, Any]:
    pine_script = payload.get("pineScript", "")
    allow_indicator_conversion = bool(payload.get("allowIndicatorConversion", True))

    parser = PineParser(pine_script)
    prepared = parser.ensure_strategy(allow_indicator_conversion=allow_indicator_conversion)
    parsed = PineParser(prepared["script"]).parse()

    return {
        "script_type": prepared["script_type"],
        "converted": prepared["converted"],
        "converted_script": prepared["script"] if prepared["converted"] else "",
        "entry_calls": len(parsed.get("entries", [])),
        "exit_calls": len(parsed.get("exits", [])),
        "close_calls": len(parsed.get("closes", [])),
        "conditions": parsed.get("raw_conditions", {}),
    }


def _run_optimization(payload: Dict[str, Any]) -> Dict[str, Any]:
    base_config = dict(payload.get("config", {}))
    optimization = payload.get("optimization", {})

    base_leverage = float(base_config.get("leverage", 2.0))
    base_slippage = float(base_config.get("slippage", 0.05))
    base_fees = float(base_config.get("fees", 0.04))

    leverage_values = optimization.get("leverage_values") or [
        max(1.0, round(base_leverage * 0.5, 4)),
        round(base_leverage, 4),
        round(base_leverage * 1.5, 4),
    ]
    slippage_values = optimization.get("slippage_values") or [
        max(0.0, round(base_slippage * 0.5, 4)),
        round(base_slippage, 4),
        round(base_slippage * 1.5 + 0.01, 4),
    ]
    fee_values = optimization.get("fee_values") or [
        max(0.0, round(base_fees * 0.5, 4)),
        round(base_fees, 4),
        round(base_fees * 1.5 + 0.01, 4),
    ]

    runs = []
    for leverage, slippage, fees in product(leverage_values, slippage_values, fee_values):
        run_payload = dict(payload)
        run_payload["config"] = {
            **base_config,
            "leverage": float(leverage),
            "slippage": float(slippage),
            "fees": float(fees),
        }
        report = _run_once(run_payload)
        runs.append(
            {
                "params": {
                    "leverage": float(leverage),
                    "slippage": float(slippage),
                    "fees": float(fees),
                },
                "metrics": report["metrics"],
                "meta": report["meta"],
            }
        )

    runs.sort(key=lambda x: (float(x["metrics"].get("total_profit", 0.0)), float(x["metrics"].get("sharpe_ratio", 0.0))), reverse=True)

    return {
        "count": len(runs),
        "best": runs[0] if runs else None,
        "top": runs[:10],
    }


def _run_stress_tests(payload: Dict[str, Any]) -> Dict[str, Any]:
    base_config = dict(payload.get("config", {}))
    base_fees = float(base_config.get("fees", 0.04))
    base_slippage = float(base_config.get("slippage", 0.05))
    base_leverage = float(base_config.get("leverage", 2.0))

    scenarios = [
        ("baseline", {}),
        ("high_fees", {"fees": round(base_fees * 2 + 0.03, 4)}),
        ("high_slippage", {"slippage": round(base_slippage * 2 + 0.05, 4)}),
        ("low_leverage", {"leverage": max(1.0, round(base_leverage * 0.5, 4))}),
        (
            "cost_shock",
            {
                "fees": round(base_fees * 2.5 + 0.05, 4),
                "slippage": round(base_slippage * 2.5 + 0.05, 4),
            },
        ),
    ]

    results = []
    for name, overrides in scenarios:
        run_payload = dict(payload)
        run_payload["config"] = {**base_config, **overrides}
        report = _run_once(run_payload)
        results.append(
            {
                "scenario": name,
                "config": run_payload["config"],
                "metrics": report["metrics"],
                "meta": report["meta"],
            }
        )

    results.sort(key=lambda x: float(x["metrics"].get("total_profit", 0.0)), reverse=True)
    return {
        "count": len(results),
        "best": results[0] if results else None,
        "results": results,
    }


def _run_walk_forward(payload: Dict[str, Any]) -> Dict[str, Any]:
    base_config = dict(payload.get("config", {}))
    wf_cfg = payload.get("walkForward", {})
    candles = DataFetcher(payload.get("dataSource", {})).load_data()

    if len(candles) < 120:
        raise ValueError("Walk-forward needs at least 120 candles")

    train_ratio = float(wf_cfg.get("train_ratio", 0.7))
    train_ratio = min(max(train_ratio, 0.55), 0.9)
    windows = int(wf_cfg.get("windows", 3))
    windows = min(max(windows, 1), 8)

    total = len(candles)
    train_size = int(total * train_ratio)
    test_size = max(20, int(total * (1.0 - train_ratio) / windows))
    step = max(10, (total - train_size - test_size) // max(1, windows - 1))

    base_leverage = float(base_config.get("leverage", 2.0))
    base_slippage = float(base_config.get("slippage", 0.05))
    base_fees = float(base_config.get("fees", 0.04))

    candidates = []
    for lev in [max(1.0, round(base_leverage * 0.75, 4)), round(base_leverage, 4), round(base_leverage * 1.25, 4)]:
        for slip in [max(0.0, round(base_slippage * 0.8, 4)), round(base_slippage, 4), round(base_slippage * 1.2 + 0.01, 4)]:
            for fee in [max(0.0, round(base_fees * 0.8, 4)), round(base_fees, 4), round(base_fees * 1.2 + 0.01, 4)]:
                candidates.append({"leverage": lev, "slippage": slip, "fees": fee})

    window_results = []
    sample_report = None

    for i in range(windows):
        start = i * step
        train_start = start
        train_end = min(train_start + train_size, total - test_size)
        test_end = min(train_end + test_size, total)
        if train_end - train_start < 40 or test_end - train_end < 20:
            continue

        train_candles = candles[train_start:train_end]
        test_candles = candles[train_end:test_end]

        best_candidate = None
        best_train_report = None
        best_score = float("-inf")

        for candidate in candidates:
            trial_payload = dict(payload)
            trial_payload["config"] = {**base_config, **candidate}
            train_report = _run_once(trial_payload, candles_override=train_candles)
            score = float(train_report["metrics"].get("total_profit", 0.0))
            if score > best_score:
                best_score = score
                best_candidate = candidate
                best_train_report = train_report

        if not best_candidate or not best_train_report:
            continue

        test_payload = dict(payload)
        test_payload["config"] = {**base_config, **best_candidate}
        test_report = _run_once(test_payload, candles_override=test_candles)

        if sample_report is None:
            sample_report = test_report

        window_results.append(
            {
                "window": i + 1,
                "train_range": {
                    "start": train_candles[0]["timestamp"],
                    "end": train_candles[-1]["timestamp"],
                },
                "test_range": {
                    "start": test_candles[0]["timestamp"],
                    "end": test_candles[-1]["timestamp"],
                },
                "best_params": best_candidate,
                "train_metrics": best_train_report["metrics"],
                "test_metrics": test_report["metrics"],
            }
        )

    if not window_results:
        raise ValueError("Walk-forward could not produce valid windows from current dataset")

    avg_test_profit = sum(float(w["test_metrics"].get("total_profit", 0.0)) for w in window_results) / len(window_results)
    avg_test_sharpe = sum(float(w["test_metrics"].get("sharpe_ratio", 0.0)) for w in window_results) / len(window_results)
    avg_test_drawdown = sum(float(w["test_metrics"].get("max_drawdown", 0.0)) for w in window_results) / len(window_results)

    return {
        "count": len(window_results),
        "windows": window_results,
        "summary": {
            "avg_test_profit": round(avg_test_profit, 8),
            "avg_test_sharpe": round(avg_test_sharpe, 6),
            "avg_test_drawdown": round(avg_test_drawdown, 4),
        },
        "sample_report": sample_report,
    }


def _run_monte_carlo(payload: Dict[str, Any]) -> Dict[str, Any]:
    _seed_rng(payload)
    mc_cfg = payload.get("monteCarlo", {})
    simulations = min(max(int(mc_cfg.get("simulations", 100)), 10), 500)
    shuffle_trades = bool(mc_cfg.get("shuffle_trades", True))

    base_report = _run_once(payload)
    base_trades = base_report.get("trades", [])
    if not base_trades:
        raise ValueError("No trades to run Monte Carlo on")

    starting_balance = float(payload.get("config", {}).get("balance", 10000))
    simulated_curves = []
    sim_metrics = []

    for sim_idx in range(simulations):
        trades = list(base_trades)
        if shuffle_trades:
            random.shuffle(trades)

        equity = starting_balance
        curve = [equity]
        for t in trades:
            equity += float(t["net_pnl"])
            curve.append(equity)

        peak = equity
        dd = 0.0
        for v in curve:
            peak = max(peak, v)
            if peak > 0:
                dd = max(dd, (peak - v) / peak)

        sim_metrics.append({
            "sim": sim_idx + 1,
            "ending_balance": round(equity, 4),
            "total_return_pct": round((equity - starting_balance) / starting_balance * 100, 4),
            "max_drawdown": round(dd * 100, 4),
        })
        simulated_curves.append(curve)

    # Compute percentile statistics
    final_balances = sorted([s["ending_balance"] for s in sim_metrics])
    drawdowns = sorted([s["max_drawdown"] for s in sim_metrics])

    def _percentile(arr, p):
        idx = int(len(arr) * p / 100)
        return arr[min(idx, len(arr) - 1)]

    return {
        "simulations": simulations,
        "base_metrics": base_report["metrics"],
        "percentiles": {
            "p5_balance": _percentile(final_balances, 5),
            "p25_balance": _percentile(final_balances, 25),
            "p50_balance": _percentile(final_balances, 50),
            "p75_balance": _percentile(final_balances, 75),
            "p95_balance": _percentile(final_balances, 95),
            "p5_drawdown": _percentile(drawdowns, 5),
            "p50_drawdown": _percentile(drawdowns, 50),
            "p95_drawdown": _percentile(drawdowns, 95),
        },
        "sim_metrics": sim_metrics[:50],  # Return first 50 for chart
        "curves": simulated_curves[:20],  # Return first 20 curves for chart
        "sample_report": base_report,
    }


def _export_results(payload: Dict[str, Any]) -> Dict[str, Any]:
    export_cfg = payload.get("export", {})
    export_type = export_cfg.get("type", "single")  # single, optimization, stress, walkforward, montecarlo
    data = export_cfg.get("data", {})

    base_dir = os.path.join(
        os.path.dirname(__file__), "exports",
        datetime.now(UTC).strftime("%Y%m%d_%H%M%S") + "_" + export_type
    )
    os.makedirs(base_dir, exist_ok=True)

    files_written = []

    if export_type == "single":
        json_path = os.path.join(base_dir, "report.json")
        ReportGenerator.save_json(json_path, data)
        files_written.append(json_path)

        if "trades" in data:
            csv_path = os.path.join(base_dir, "trades.csv")
            ReportGenerator.save_csv(csv_path, data["trades"])
            files_written.append(csv_path)

        if "equity_curve" in data:
            eq_path = os.path.join(base_dir, "equity_curve.csv")
            ReportGenerator.save_csv(eq_path, data["equity_curve"])
            files_written.append(eq_path)

            svg_path = os.path.join(base_dir, "equity_curve.svg")
            ReportGenerator.save_equity_svg(svg_path, data["equity_curve"])
            files_written.append(svg_path)

    else:
        json_path = os.path.join(base_dir, f"{export_type}_results.json")
        ReportGenerator.save_json(json_path, data)
        files_written.append(json_path)

        # Extract tabular data if available
        rows = data.get("results") or data.get("top") or data.get("windows") or data.get("sim_metrics")
        if rows and isinstance(rows, list) and isinstance(rows[0], dict):
            csv_path = os.path.join(base_dir, f"{export_type}_summary.csv")
            flat_rows = []
            for row in rows:
                flat = {}
                for k, v in row.items():
                    if isinstance(v, dict):
                        for kk, vv in v.items():
                            flat[f"{k}_{kk}"] = vv
                    else:
                        flat[k] = v
                flat_rows.append(flat)
            ReportGenerator.save_csv(csv_path, flat_rows)
            files_written.append(csv_path)

    return {
        "export_dir": base_dir,
        "files": files_written,
        "count": len(files_written),
    }


def main() -> None:
    try:
        raw = sys.stdin.read().strip()
        if not raw:
            raise ValueError("No input payload received")

        payload = json.loads(raw)
        action = payload.get("action")
        _seed_rng(payload)

        if action == "run_backtest":
            output = _run_once(payload)
            print(json.dumps({"ok": True, "data": output}))
            return

        if action == "run_automation_5":
            runs = [_run_once(payload, run_index=i) for i in range(1, 6)]
            saved = _save_automation_reports(runs)
            print(json.dumps({"ok": True, "data": {"runs": runs, "saved": saved}}))
            return

        if action == "validate_script":
            result = _validate_script(payload)
            print(json.dumps({"ok": True, "data": result}))
            return

        if action == "run_optimization":
            result = _run_optimization(payload)
            print(json.dumps({"ok": True, "data": result}))
            return

        if action == "run_stress_tests":
            result = _run_stress_tests(payload)
            print(json.dumps({"ok": True, "data": result}))
            return

        if action == "run_walk_forward":
            result = _run_walk_forward(payload)
            print(json.dumps({"ok": True, "data": result}))
            return

        if action == "run_monte_carlo":
            result = _run_monte_carlo(payload)
            print(json.dumps({"ok": True, "data": result}))
            return

        if action == "export_results":
            result = _export_results(payload)
            print(json.dumps({"ok": True, "data": result}))
            return

        raise ValueError(f"Unsupported action: {action}")
    except BacktestError as exc:
        print(json.dumps({"ok": False, "error": str(exc), "error_category": exc.category}))
        sys.exit(1)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc), "error_category": "unknown"}))
        sys.exit(1)


if __name__ == "__main__":
    main()
