"""Candle-by-candle backtester for parsed Pine conditions."""

from __future__ import annotations

import math
from statistics import mean, pstdev
from typing import Any, Dict, List, Optional


class SeriesView:
    """Represents a series at current index while remaining slice-compatible."""

    def __init__(self, values: List[float], idx: int):
        self.values = values
        self.idx = idx

    def current(self) -> float:
        return float(self.values[self.idx])

    def __float__(self) -> float:
        return self.current()

    def __len__(self) -> int:
        return len(self.values)

    def __getitem__(self, key):
        return self.values[key]

    def _coerce(self, other: Any) -> float:
        if isinstance(other, SeriesView):
            return other.current()
        return float(other)

    def __lt__(self, other: Any) -> bool:
        return self.current() < self._coerce(other)

    def __le__(self, other: Any) -> bool:
        return self.current() <= self._coerce(other)

    def __gt__(self, other: Any) -> bool:
        return self.current() > self._coerce(other)

    def __ge__(self, other: Any) -> bool:
        return self.current() >= self._coerce(other)

    def __eq__(self, other: Any) -> bool:  # type: ignore[override]
        return self.current() == self._coerce(other)

    def __ne__(self, other: Any) -> bool:  # type: ignore[override]
        return self.current() != self._coerce(other)


def _sma(values: List[float], length: int, idx: int) -> float:
    if length <= 0 or idx + 1 < length:
        return float("nan")
    window = values[idx - length + 1 : idx + 1]
    return sum(window) / len(window)


def _ema(values: List[float], length: int, idx: int) -> float:
    if length <= 0 or idx < 0:
        return float("nan")
    alpha = 2 / (length + 1)
    ema_value = values[0]
    for i in range(1, idx + 1):
        ema_value = alpha * values[i] + (1 - alpha) * ema_value
    return ema_value


def _rsi(values: List[float], length: int, idx: int) -> float:
    if length <= 0 or idx < length:
        return float("nan")
    gains = []
    losses = []
    for i in range(idx - length + 1, idx + 1):
        diff = values[i] - values[i - 1]
        gains.append(max(diff, 0.0))
        losses.append(abs(min(diff, 0.0)))
    avg_gain = sum(gains) / length
    avg_loss = sum(losses) / length
    if avg_loss == 0:
        return 100.0
    rs = avg_gain / avg_loss
    return 100 - (100 / (1 + rs))


def _cross_over(a: Any, b: Any, prev_a: Any, prev_b: Any) -> bool:
    return prev_a <= prev_b and a > b


def _cross_under(a: Any, b: Any, prev_a: Any, prev_b: Any) -> bool:
    return prev_a >= prev_b and a < b


def _macd(values: List[float], fast: int, slow: int, signal: int, idx: int):
    """Returns (macd_line, signal_line, histogram) at idx."""
    fast_ema = _ema(values, fast, idx)
    slow_ema = _ema(values, slow, idx)
    macd_line = fast_ema - slow_ema
    # Build macd series up to idx for signal line
    macd_series = []
    for i in range(idx + 1):
        f = _ema(values, fast, i)
        s = _ema(values, slow, i)
        macd_series.append(f - s)
    sig = _ema(macd_series, signal, idx) if len(macd_series) > signal else macd_line
    return macd_line, sig, macd_line - sig


def _atr(highs: List[float], lows: List[float], closes: List[float], length: int, idx: int) -> float:
    """Average True Range."""
    if idx < 1 or length <= 0:
        return float("nan")
    tr_values = []
    for i in range(max(1, idx - length + 1), idx + 1):
        hl = highs[i] - lows[i]
        hc = abs(highs[i] - closes[i - 1])
        lc = abs(lows[i] - closes[i - 1])
        tr_values.append(max(hl, hc, lc))
    return sum(tr_values) / len(tr_values) if tr_values else float("nan")


def _bb(values: List[float], length: int, mult: float, idx: int):
    """Bollinger Bands: returns (middle, upper, lower)."""
    middle = _sma(values, length, idx)
    if math.isnan(middle) or idx + 1 < length:
        return middle, middle, middle
    window = values[idx - length + 1: idx + 1]
    avg = sum(window) / len(window)
    variance = sum((x - avg) ** 2 for x in window) / len(window)
    std = math.sqrt(variance)
    return middle, middle + mult * std, middle - mult * std


def _stoch(highs: List[float], lows: List[float], closes: List[float], k_length: int, idx: int) -> float:
    """Stochastic %K."""
    if idx + 1 < k_length or k_length <= 0:
        return float("nan")
    hh = max(highs[idx - k_length + 1: idx + 1])
    ll = min(lows[idx - k_length + 1: idx + 1])
    if hh == ll:
        return 50.0
    return ((closes[idx] - ll) / (hh - ll)) * 100


def _wma(values: List[float], length: int, idx: int) -> float:
    """Weighted Moving Average."""
    if length <= 0 or idx + 1 < length:
        return float("nan")
    window = values[idx - length + 1: idx + 1]
    weights = list(range(1, length + 1))
    return sum(w * v for w, v in zip(weights, window)) / sum(weights)


def _vwma(prices: List[float], volumes: List[float], length: int, idx: int) -> float:
    """Volume Weighted Moving Average."""
    if length <= 0 or idx + 1 < length:
        return float("nan")
    p_win = prices[idx - length + 1: idx + 1]
    v_win = volumes[idx - length + 1: idx + 1]
    total_vol = sum(v_win)
    if total_vol == 0:
        return _sma(prices, length, idx)
    return sum(p * v for p, v in zip(p_win, v_win)) / total_vol


def _highest(values: List[float], length: int, idx: int) -> float:
    if length <= 0 or idx + 1 < length:
        return float("nan")
    return max(values[idx - length + 1: idx + 1])


def _lowest(values: List[float], length: int, idx: int) -> float:
    if length <= 0 or idx + 1 < length:
        return float("nan")
    return min(values[idx - length + 1: idx + 1])


def _change(values: List[float], idx: int) -> float:
    if idx < 1:
        return 0.0
    return values[idx] - values[idx - 1]


class Backtester:
    def __init__(self, strategy: Dict[str, Any], data: List[Dict[str, Any]], config: Dict[str, Any]):
        self.strategy = strategy
        self.data = data
        self.config = config

        self.starting_balance = float(config.get("balance", 1000.0))
        self.balance = self.starting_balance
        self.leverage = float(config.get("leverage", 1.0))
        self.slippage_pct = float(config.get("slippage", 0.0)) / 100.0
        self.fee_pct = float(config.get("fees", 0.0)) / 100.0

        # Maker/taker fee model
        self.maker_fee_pct = float(config.get("maker_fee", self.fee_pct * 100)) / 100.0
        self.taker_fee_pct = float(config.get("taker_fee", self.fee_pct * 100)) / 100.0

        # Position sizing mode: "fixed_pct" (default), "fixed_qty", "risk_per_trade"
        self.sizing_mode = config.get("sizing_mode", "fixed_pct")
        self.fixed_qty = float(config.get("fixed_qty", 0))
        self.risk_per_trade_pct = float(config.get("risk_per_trade", 2.0)) / 100.0

        # Stop-loss / take-profit (percentage from entry)
        self.stop_loss_pct = float(config.get("stop_loss", 0)) / 100.0
        self.take_profit_pct = float(config.get("take_profit", 0)) / 100.0

        # Risk guardrails
        self.max_position_pct = float(config.get("max_position_pct", 100)) / 100.0
        self.max_drawdown_stop = float(config.get("max_drawdown_stop", 0)) / 100.0
        self.daily_loss_limit = float(config.get("daily_loss_limit", 0))

        # Spread model (bid-ask spread as a percentage)
        self.spread_pct = float(config.get("spread", 0)) / 100.0

        # Liquidation check enabled
        self.liquidation_enabled = bool(config.get("liquidation_check", True))

        # Multi-position mode
        self.multi_position = bool(config.get("multi_position", False))

        self.position: Optional[Dict[str, Any]] = None
        self.positions: List[Dict[str, Any]] = []  # For multi-position mode
        self.trades: List[Dict[str, Any]] = []
        self.equity_curve: List[Dict[str, Any]] = []
        self.event_log: List[Dict[str, Any]] = []
        self.exposure_curve: List[Dict[str, Any]] = []
        self._halted = False
        self._halt_reason = ""
        self._daily_pnl = 0.0
        self._last_date = ""

        self.close_series = [float(row["close"]) for row in data]
        self.open_series = [float(row["open"]) for row in data]
        self.high_series = [float(row["high"]) for row in data]
        self.low_series = [float(row["low"]) for row in data]
        self.volume_series = [float(row.get("volume", 0.0)) for row in data]

    def _log_event(self, idx: int, event_type: str, detail: Dict[str, Any]) -> None:
        self.event_log.append({
            "bar": idx,
            "timestamp": self.data[idx]["timestamp"] if idx < len(self.data) else "",
            "type": event_type,
            **detail,
        })

    def _check_guardrails(self, idx: int, close: float) -> bool:
        if self._halted:
            return False

        # Max drawdown stop
        if self.max_drawdown_stop > 0 and self.equity_curve:
            peak = max(p["equity"] for p in self.equity_curve)
            current_equity = self.balance
            if self.position:
                direction = self.position.get("direction", "long")
                if direction == "long":
                    current_equity += (close - self.position["entry_price"]) * self.position["qty"]
                else:
                    current_equity += (self.position["entry_price"] - close) * self.position["qty"]
            if peak > 0 and (peak - current_equity) / peak >= self.max_drawdown_stop:
                self._halted = True
                self._halt_reason = f"Max drawdown stop reached ({self.max_drawdown_stop*100:.1f}%)"
                self._log_event(idx, "guardrail_halt", {"reason": self._halt_reason})
                return False

        # Daily loss limit
        if self.daily_loss_limit > 0:
            current_date = self.data[idx]["timestamp"][:10]
            if current_date != self._last_date:
                self._daily_pnl = 0.0
                self._last_date = current_date
            if self._daily_pnl <= -self.daily_loss_limit:
                self._log_event(idx, "daily_loss_limit", {"daily_pnl": self._daily_pnl})
                return False

        return True

    def _pre_trade_check(self, idx: int, notional: float) -> bool:
        # Max position size check
        if self.max_position_pct < 1.0:
            max_allowed = self.balance * self.leverage * self.max_position_pct
            if notional > max_allowed:
                self._log_event(idx, "risk_reject", {
                    "reason": "position_size_exceeded",
                    "requested": round(notional, 4),
                    "max_allowed": round(max_allowed, 4),
                })
                return False
        return True

    def run(self) -> Dict[str, Any]:
        if len(self.data) < 3:
            raise ValueError("Need at least 3 candles to run a backtest")

        for idx, candle in enumerate(self.data):
            close = float(candle["close"])
            high = float(candle["high"])
            low = float(candle["low"])

            # Check liquidation on open positions
            if idx > 0:
                self._check_liquidation(idx, high, low, close)

            # Check stop-loss / take-profit on open positions
            if idx > 0 and self.position is not None:
                self._check_sl_tp(idx, high, low, close)

            # Multi-position SL/TP
            if idx > 0 and self.multi_position:
                for pos in list(self.positions):
                    self._check_sl_tp_pos(idx, high, low, close, pos)

            if idx > 0 and not self._halted:
                if self._check_guardrails(idx, close):
                    if self.multi_position:
                        # Multi-position: can open without closing existing
                        if self._evaluate("entry_condition", idx):
                            self._enter_position(idx, close, "long")
                        elif self._evaluate("short_entry_condition", idx):
                            self._enter_position(idx, close, "short")
                        # Close matching positions on exit signals
                        if self._evaluate("exit_condition", idx) or self._evaluate("close_condition", idx):
                            for pos in [p for p in self.positions if p.get("direction") == "long"]:
                                self._exit_position(idx, close, position_override=pos)
                        if self._evaluate("short_exit_condition", idx) or self._evaluate("close_condition", idx):
                            for pos in [p for p in self.positions if p.get("direction") == "short"]:
                                self._exit_position(idx, close, position_override=pos)
                    elif self.position is None:
                        # Check entry for both long and short
                        if self._evaluate("entry_condition", idx):
                            self._enter_position(idx, close, "long")
                        elif self._evaluate("short_entry_condition", idx):
                            self._enter_position(idx, close, "short")
                    else:
                        direction = self.position.get("direction", "long")
                        if direction == "long" and (
                            self._evaluate("exit_condition", idx) or self._evaluate("close_condition", idx)
                        ):
                            self._exit_position(idx, close)
                        elif direction == "short" and (
                            self._evaluate("short_exit_condition", idx) or self._evaluate("close_condition", idx)
                        ):
                            self._exit_position(idx, close)

            self._mark_equity(idx, close)
            self._mark_exposure(idx, close)

        # Close remaining positions
        if self.position is not None:
            self._exit_position(len(self.data) - 1, float(self.data[-1]["close"]))
        for pos in list(self.positions):
            self._exit_position(len(self.data) - 1, float(self.data[-1]["close"]), position_override=pos)

        metrics = self._compute_metrics()
        return {
            "trades": self.trades,
            "metrics": metrics,
            "equity_curve": self.equity_curve,
            "event_log": self.event_log,
            "exposure_curve": self.exposure_curve,
            "candles": [
                {
                    "timestamp": c["timestamp"],
                    "open": float(c["open"]),
                    "high": float(c["high"]),
                    "low": float(c["low"]),
                    "close": float(c["close"]),
                }
                for c in self.data
            ],
        }

    def _check_sl_tp(self, idx: int, high: float, low: float, close: float) -> None:
        if self.position is None:
            return
        self._check_sl_tp_pos(idx, high, low, close, self.position)

    def _check_sl_tp_pos(self, idx: int, high: float, low: float, close: float,
                          pos: Dict[str, Any]) -> None:
        direction = pos.get("direction", "long")
        entry = pos["entry_price"]

        if direction == "long":
            if self.stop_loss_pct > 0:
                sl_price = entry * (1 - self.stop_loss_pct)
                if low <= sl_price:
                    self._log_event(idx, "stop_loss_hit", {"price": sl_price, "direction": direction})
                    self._exit_position(idx, sl_price, position_override=pos if self.multi_position else None)
                    return
            if self.take_profit_pct > 0:
                tp_price = entry * (1 + self.take_profit_pct)
                if high >= tp_price:
                    self._log_event(idx, "take_profit_hit", {"price": tp_price, "direction": direction})
                    self._exit_position(idx, tp_price, position_override=pos if self.multi_position else None)
                    return
        else:  # short
            if self.stop_loss_pct > 0:
                sl_price = entry * (1 + self.stop_loss_pct)
                if high >= sl_price:
                    self._log_event(idx, "stop_loss_hit", {"price": sl_price, "direction": direction})
                    self._exit_position(idx, sl_price, position_override=pos if self.multi_position else None)
                    return
            if self.take_profit_pct > 0:
                tp_price = entry * (1 - self.take_profit_pct)
                if low <= tp_price:
                    self._log_event(idx, "take_profit_hit", {"price": tp_price, "direction": direction})
                    self._exit_position(idx, tp_price, position_override=pos if self.multi_position else None)
                    return

    def _check_liquidation(self, idx: int, high: float, low: float, close: float) -> None:
        """Check if any position hit its liquidation price."""
        if not self.liquidation_enabled:
            return

        # Single position mode
        if self.position and self.position.get("liquidation_price"):
            liq = self.position["liquidation_price"]
            direction = self.position.get("direction", "long")
            if direction == "long" and low <= liq:
                self._log_event(idx, "liquidation", {"price": liq, "direction": direction})
                self._exit_position(idx, liq)
                return
            elif direction == "short" and high >= liq:
                self._log_event(idx, "liquidation", {"price": liq, "direction": direction})
                self._exit_position(idx, liq)
                return

        # Multi-position mode
        for pos in list(self.positions):
            liq = pos.get("liquidation_price")
            if not liq:
                continue
            direction = pos.get("direction", "long")
            if direction == "long" and low <= liq:
                self._log_event(idx, "liquidation", {"price": liq, "direction": direction})
                self._exit_position(idx, liq, position_override=pos)
            elif direction == "short" and high >= liq:
                self._log_event(idx, "liquidation", {"price": liq, "direction": direction})
                self._exit_position(idx, liq, position_override=pos)

    def _evaluate(self, condition_key: str, idx: int) -> bool:
        expr = self.strategy.get(condition_key, "")
        if not expr or expr == "True" and condition_key.startswith("short_"):
            return False
        if not expr:
            return False

        def sma(series, length: int):
            if isinstance(series, SeriesView):
                return _sma(series.values, int(length), idx)
            return _sma(series, int(length), idx)

        def ema(series, length: int):
            if isinstance(series, SeriesView):
                return _ema(series.values, int(length), idx)
            return _ema(series, int(length), idx)

        def rsi(series, length: int):
            if isinstance(series, SeriesView):
                return _rsi(series.values, int(length), idx)
            return _rsi(series, int(length), idx)

        def macd(series, fast=12, slow=26, signal=9):
            vals = series.values if isinstance(series, SeriesView) else series
            return _macd(vals, int(fast), int(slow), int(signal), idx)

        def atr(length: int):
            return _atr(self.high_series, self.low_series, self.close_series, int(length), idx)

        def bb(series, length=20, mult=2.0):
            vals = series.values if isinstance(series, SeriesView) else series
            return _bb(vals, int(length), float(mult), idx)

        def stoch(k_length=14):
            return _stoch(self.high_series, self.low_series, self.close_series, int(k_length), idx)

        def wma(series, length: int):
            vals = series.values if isinstance(series, SeriesView) else series
            return _wma(vals, int(length), idx)

        def vwma(series, length: int):
            vals = series.values if isinstance(series, SeriesView) else series
            return _vwma(vals, self.volume_series, int(length), idx)

        def highest(series, length: int):
            vals = series.values if isinstance(series, SeriesView) else series
            return _highest(vals, int(length), idx)

        def lowest(series, length: int):
            vals = series.values if isinstance(series, SeriesView) else series
            return _lowest(vals, int(length), idx)

        def change(series):
            vals = series.values if isinstance(series, SeriesView) else series
            return _change(vals, idx)

        def cross_over(left: Any, right: Any) -> bool:
            if idx < 1:
                return False
            prev_left = self._eval_value(left, idx - 1)
            prev_right = self._eval_value(right, idx - 1)
            curr_left = self._eval_value(left, idx)
            curr_right = self._eval_value(right, idx)
            return _cross_over(curr_left, curr_right, prev_left, prev_right)

        def cross_under(left: Any, right: Any) -> bool:
            if idx < 1:
                return False
            prev_left = self._eval_value(left, idx - 1)
            prev_right = self._eval_value(right, idx - 1)
            curr_left = self._eval_value(left, idx)
            curr_right = self._eval_value(right, idx)
            return _cross_under(curr_left, curr_right, prev_left, prev_right)

        safe_globals = {"__builtins__": {}}
        close_view = SeriesView(self.close_series, idx)
        open_view = SeriesView(self.open_series, idx)
        high_view = SeriesView(self.high_series, idx)
        low_view = SeriesView(self.low_series, idx)
        volume_view = SeriesView(self.volume_series, idx)
        safe_locals = {
            "sma": sma,
            "ema": ema,
            "rsi": rsi,
            "macd": macd,
            "atr": atr,
            "bb": bb,
            "stoch": stoch,
            "wma": wma,
            "vwma": vwma,
            "highest": highest,
            "lowest": lowest,
            "change": change,
            "cross_over": cross_over,
            "cross_under": cross_under,
            "close_series": close_view,
            "open_series": open_view,
            "high_series": high_view,
            "low_series": low_view,
            "volume_series": volume_view,
            "math": math,
            "tr": _atr(self.high_series, self.low_series, self.close_series, 1, idx),
        }

        try:
            result = eval(expr, safe_globals, safe_locals)
            return bool(result)
        except Exception as exc:
            raise ValueError(f"Failed to evaluate condition '{expr}': {exc}") from exc

    def _eval_value(self, value: Any, idx: int) -> float:
        if isinstance(value, (int, float)):
            return float(value)
        if isinstance(value, list):
            return float(value[idx])
        return float(value)

    def _compute_qty(self, entry_price: float, direction: str) -> float:
        if self.sizing_mode == "fixed_qty" and self.fixed_qty > 0:
            return self.fixed_qty

        if self.sizing_mode == "risk_per_trade" and self.stop_loss_pct > 0:
            risk_amount = self.balance * self.risk_per_trade_pct
            risk_per_unit = entry_price * self.stop_loss_pct
            if risk_per_unit > 0:
                return risk_amount / risk_per_unit
            # Fall through to default

        # Default: fixed_pct — full balance * leverage
        notional = self.balance * self.leverage
        return notional / entry_price if entry_price > 0 else 0

    def _enter_position(self, idx: int, close: float, direction: str = "long") -> None:
        # Apply spread: buy at ask (higher), sell at bid (lower)
        half_spread = close * self.spread_pct / 2
        if direction == "long":
            entry_price = (close + half_spread) * (1 + self.slippage_pct)
        else:
            entry_price = (close - half_spread) * (1 - self.slippage_pct)

        qty = self._compute_qty(entry_price, direction)
        notional = qty * entry_price

        if not self._pre_trade_check(idx, notional):
            return

        entry_fee = notional * self.taker_fee_pct
        self.balance -= entry_fee

        # Compute liquidation price if enabled
        liq_price = None
        if self.liquidation_enabled and self.leverage > 1:
            margin = notional / self.leverage
            if direction == "long":
                liq_price = entry_price * (1 - 1 / self.leverage * 0.95)
            else:
                liq_price = entry_price * (1 + 1 / self.leverage * 0.95)

        position = {
            "entry_idx": idx,
            "entry_time": self.data[idx]["timestamp"],
            "entry_price": entry_price,
            "qty": qty,
            "entry_fee": entry_fee,
            "direction": direction,
            "liquidation_price": liq_price,
        }

        if self.multi_position:
            self.positions.append(position)
        else:
            self.position = position

        self._log_event(idx, "entry", {
            "direction": direction,
            "price": round(entry_price, 8),
            "qty": round(qty, 8),
            "fee": round(entry_fee, 8),
            "liquidation_price": round(liq_price, 8) if liq_price else None,
        })

    def _exit_position(self, idx: int, close: float, position_override: Optional[Dict[str, Any]] = None) -> None:
        pos = position_override or self.position
        if pos is None:
            return

        direction = pos.get("direction", "long")
        half_spread = close * self.spread_pct / 2

        if direction == "long":
            exit_price = (close - half_spread) * (1 - self.slippage_pct)
        else:
            exit_price = (close + half_spread) * (1 + self.slippage_pct)

        qty = pos["qty"]
        entry_price = pos["entry_price"]
        notional = qty * exit_price
        exit_fee = notional * self.maker_fee_pct

        if direction == "long":
            gross_pnl = (exit_price - entry_price) * qty
        else:
            gross_pnl = (entry_price - exit_price) * qty

        net_pnl = gross_pnl - exit_fee
        self.balance += net_pnl
        self._daily_pnl += net_pnl

        trade = {
            "entry_time": pos["entry_time"],
            "exit_time": self.data[idx]["timestamp"],
            "entry_price": round(entry_price, 8),
            "exit_price": round(exit_price, 8),
            "qty": round(qty, 8),
            "direction": direction,
            "gross_pnl": round(gross_pnl, 8),
            "net_pnl": round(net_pnl, 8),
            "entry_fee": round(pos["entry_fee"], 8),
            "exit_fee": round(exit_fee, 8),
            "winner": net_pnl > 0,
        }
        self.trades.append(trade)

        self._log_event(idx, "exit", {
            "direction": direction,
            "price": round(exit_price, 8),
            "pnl": round(net_pnl, 8),
        })

        if position_override:
            if position_override in self.positions:
                self.positions.remove(position_override)
        else:
            self.position = None

    def _mark_equity(self, idx: int, close: float) -> None:
        equity = self.balance
        if self.position is not None:
            direction = self.position.get("direction", "long")
            if direction == "long":
                equity += (close - self.position["entry_price"]) * self.position["qty"]
            else:
                equity += (self.position["entry_price"] - close) * self.position["qty"]
        for pos in self.positions:
            d = pos.get("direction", "long")
            if d == "long":
                equity += (close - pos["entry_price"]) * pos["qty"]
            else:
                equity += (pos["entry_price"] - close) * pos["qty"]

        self.equity_curve.append(
            {
                "timestamp": self.data[idx]["timestamp"],
                "equity": round(equity, 8),
            }
        )

    def _mark_exposure(self, idx: int, close: float) -> None:
        active_pos = self.position or (self.positions[0] if self.positions else None)
        if active_pos is None:
            self.exposure_curve.append({
                "timestamp": self.data[idx]["timestamp"],
                "exposure": 0.0,
                "direction": "flat",
            })
        else:
            # Aggregate all positions' exposure
            total_notional = 0.0
            net_direction = "flat"
            if self.position:
                n = self.position["qty"] * close
                total_notional += n if self.position.get("direction") == "long" else -n
            for pos in self.positions:
                n = pos["qty"] * close
                total_notional += n if pos.get("direction") == "long" else -n
            if total_notional > 0:
                net_direction = "long"
            elif total_notional < 0:
                net_direction = "short"
            exposure_pct = (abs(total_notional) / self.balance * 100) if self.balance > 0 else 0
            self.exposure_curve.append({
                "timestamp": self.data[idx]["timestamp"],
                "exposure": round(exposure_pct, 4),
                "direction": net_direction,
            })

    def _compute_metrics(self) -> Dict[str, Any]:
        total_net = sum(t["net_pnl"] for t in self.trades)
        wins = [t for t in self.trades if t["winner"]]
        losses = [t for t in self.trades if not t["winner"]]
        long_trades = [t for t in self.trades if t.get("direction", "long") == "long"]
        short_trades = [t for t in self.trades if t.get("direction", "long") == "short"]
        win_rate = (len(wins) / len(self.trades) * 100) if self.trades else 0.0

        gross_profit = sum(t["net_pnl"] for t in wins)
        gross_loss = abs(sum(t["net_pnl"] for t in losses))
        profit_factor = (gross_profit / gross_loss) if gross_loss > 0 else float("inf")

        drawdown = 0.0
        peak = float("-inf")
        for point in self.equity_curve:
            value = point["equity"]
            peak = max(peak, value)
            if peak > 0:
                drawdown = max(drawdown, (peak - value) / peak)

        returns = []
        for i in range(1, len(self.equity_curve)):
            prev_eq = self.equity_curve[i - 1]["equity"]
            curr_eq = self.equity_curve[i]["equity"]
            if prev_eq != 0:
                returns.append((curr_eq - prev_eq) / prev_eq)

        if returns and pstdev(returns) > 0:
            sharpe = (mean(returns) / pstdev(returns)) * math.sqrt(252)
        else:
            sharpe = 0.0

        # Sortino ratio (downside deviation only)
        downside_returns = [r for r in returns if r < 0]
        if downside_returns and pstdev(downside_returns) > 0:
            sortino = (mean(returns) / pstdev(downside_returns)) * math.sqrt(252)
        else:
            sortino = 0.0

        # Calmar ratio
        annual_return = mean(returns) * 252 if returns else 0.0
        calmar = (annual_return / drawdown) if drawdown > 0 else 0.0

        # Value at Risk (95%) and Conditional VaR
        var_95 = 0.0
        cvar_95 = 0.0
        if returns:
            sorted_returns = sorted(returns)
            var_idx = max(0, int(len(sorted_returns) * 0.05) - 1)
            var_95 = sorted_returns[var_idx]
            tail = sorted_returns[: var_idx + 1]
            cvar_95 = mean(tail) if tail else var_95

        # Average win/loss
        avg_win = mean([t["net_pnl"] for t in wins]) if wins else 0.0
        avg_loss = mean([t["net_pnl"] for t in losses]) if losses else 0.0

        # Long/short contribution
        long_pnl = sum(t["net_pnl"] for t in long_trades)
        short_pnl = sum(t["net_pnl"] for t in short_trades)

        result: Dict[str, Any] = {
            "trade_count": len(self.trades),
            "long_count": len(long_trades),
            "short_count": len(short_trades),
            "win_rate": round(win_rate, 4),
            "total_profit": round(total_net, 8),
            "long_profit": round(long_pnl, 8),
            "short_profit": round(short_pnl, 8),
            "ending_balance": round(self.balance, 8),
            "max_drawdown": round(drawdown * 100, 4),
            "sharpe_ratio": round(sharpe, 6),
            "sortino_ratio": round(sortino, 6),
            "calmar_ratio": round(calmar, 6),
            "var_95": round(var_95, 8),
            "cvar_95": round(cvar_95, 8),
            "profit_factor": round(profit_factor, 6) if math.isfinite(profit_factor) else "inf",
            "avg_win": round(avg_win, 8),
            "avg_loss": round(avg_loss, 8),
        }

        if self._halted:
            result["halted"] = True
            result["halt_reason"] = self._halt_reason

        return result
