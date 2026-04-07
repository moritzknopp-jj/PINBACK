"""Minimal Pine Script strategy parser used by the local backtester."""

from __future__ import annotations

import re
from typing import Any, Dict, List


# Unsupported Pine constructs with line-level diagnostics
_UNSUPPORTED_PATTERNS = [
    (r'\bswitch\b', "switch statements are not supported — use if/else chains instead"),
    (r'\bfor\s+.*\bin\b', "for-in loops are not supported — unroll or simplify logic"),
    (r'\bwhile\b', "while loops are not supported — use fixed-iteration logic"),
    (r'\barray\.(new|push|pop|get|set)', "array operations are not supported — use simple variables"),
    (r'\bmatrix\.(new|get|set)', "matrix operations are not supported"),
    (r'\bmap\.(new|put|get)', "map operations are not supported"),
    (r'\bimport\s+', "library imports are not supported — inline the code"),
    (r'\bexport\s+', "library exports are not supported"),
    (r'\brequest\.(security|earnings|dividends|splits|quandl)', "request.* functions are not supported — use single-timeframe data"),
    (r'\bstrategy\.(risk|order)', "strategy.risk/order functions are not yet supported"),
    (r'\bta\.pivothigh|ta\.pivotlow', "pivot functions are not yet supported"),
    (r'\bstring\.(tostring|format)', "string functions are not supported"),
    (r'\bline\.new|label\.new|box\.new|table\.new', "drawing objects are not supported (visual only)"),
    (r'\balert\(|alertcondition\(', "alerts are not supported in backtesting"),
    (r'\bplot(shape|char|arrow|candle)\(', "plot shapes/chars are visual only — ignored"),
    (r'\binput\.(source|session|symbol)', "advanced input types are not supported — use defaults"),
    (r'\bta\.supertrend', "ta.supertrend is not yet supported — approximate with ATR bands"),
    (r'\bta\.dmi|ta\.adx', "ta.dmi/ta.adx are not yet built-in — approximate with manual calculation"),
]


class PineParser:
    """Parses common strategy statements and compiles conditions."""

    def __init__(self, pine_script: str):
        self.pine_script = (pine_script or "").strip()

    # ── Unsupported construct detector ──────────────────────────
    def detect_unsupported(self) -> List[Dict[str, Any]]:
        """Return line-level diagnostics for unsupported Pine constructs."""
        diagnostics: List[Dict[str, Any]] = []
        for line_no, line in enumerate(self.pine_script.splitlines(), start=1):
            stripped = line.strip()
            if not stripped or stripped.startswith("//"):
                continue
            for pattern, hint in _UNSUPPORTED_PATTERNS:
                if re.search(pattern, stripped, flags=re.IGNORECASE):
                    diagnostics.append({
                        "line": line_no,
                        "text": stripped[:120],
                        "hint": hint,
                    })
        return diagnostics

    def parse(self) -> Dict[str, Any]:
        if not self.pine_script:
            raise ValueError("Pine Script is empty")

        assignments = self._extract_assignments()

        entries = self._extract_calls("strategy.entry")
        exits = self._extract_calls("strategy.exit")
        closes = self._extract_calls("strategy.close")

        entry_condition = self._extract_condition_for_call("strategy.entry")
        exit_condition = self._extract_condition_for_call("strategy.exit")
        close_condition = self._extract_condition_for_call("strategy.close")

        # Detect short entry/exit
        short_entry_condition = self._extract_short_entry_condition()
        short_exit_condition = self._extract_short_exit_condition()

        return {
            "entries": entries,
            "exits": exits,
            "closes": closes,
            "entry_condition": self._compile_condition(entry_condition, assignments),
            "exit_condition": self._compile_condition(exit_condition, assignments),
            "close_condition": self._compile_condition(close_condition, assignments),
            "short_entry_condition": self._compile_condition(short_entry_condition, assignments),
            "short_exit_condition": self._compile_condition(short_exit_condition, assignments),
            "raw_conditions": {
                "entry": entry_condition,
                "exit": exit_condition,
                "close": close_condition,
                "short_entry": short_entry_condition,
                "short_exit": short_exit_condition,
            },
            "assignments": assignments,
        }

    def detect_script_type(self) -> str:
        if re.search(r"\bstrategy\s*\(", self.pine_script, flags=re.IGNORECASE):
            return "strategy"
        if re.search(r"\b(indicator|study)\s*\(", self.pine_script, flags=re.IGNORECASE):
            return "indicator"
        return "unknown"

    def ensure_strategy(self, allow_indicator_conversion: bool) -> Dict[str, Any]:
        script_type = self.detect_script_type()
        if script_type == "strategy":
            return {
                "script": self.pine_script,
                "script_type": script_type,
                "converted": False,
            }

        if script_type == "indicator" and allow_indicator_conversion:
            converted = self.convert_indicator_to_strategy()
            return {
                "script": converted,
                "script_type": script_type,
                "converted": True,
            }

        if script_type == "indicator" and not allow_indicator_conversion:
            raise ValueError(
                "Only strategy scripts are accepted in strict mode. "
                "Enable auto-convert to transform indicator scripts into strategies."
            )

        raise ValueError(
            "Script must declare strategy(...) or indicator(...). "
            "Unable to identify script type."
        )

    def convert_indicator_to_strategy(self) -> str:
        if self.detect_script_type() != "indicator":
            raise ValueError("convert_indicator_to_strategy() expects an indicator/study script")

        lines = self.pine_script.splitlines()
        converted_lines = []
        header_replaced = False

        for line in lines:
            if not header_replaced and re.search(r"\b(indicator|study)\s*\(", line, flags=re.IGNORECASE):
                converted_lines.append(
                    re.sub(
                        r"\b(indicator|study)\s*\(",
                        "strategy(",
                        line,
                        count=1,
                        flags=re.IGNORECASE,
                    )
                )
                header_replaced = True
                continue
            converted_lines.append(line)

        script = "\n".join(converted_lines)

        # Detect signal patterns — expanded pattern recognition
        crossover_match = re.search(r"(crossover\s*\([^\n]+\))", script, flags=re.IGNORECASE)
        crossunder_match = re.search(r"(crossunder\s*\([^\n]+\))", script, flags=re.IGNORECASE)

        # Threshold crossing: rsi < 30 / rsi > 70 style
        rsi_oversold = re.search(r"(rsi\s*\([^)]+\)\s*<\s*\d+)", script, flags=re.IGNORECASE)
        rsi_overbought = re.search(r"(rsi\s*\([^)]+\)\s*>\s*\d+)", script, flags=re.IGNORECASE)

        # Momentum: close > ema / close < ema
        momentum_long = re.search(r"(close\s*>\s*(?:ema|sma)\s*\([^)]+\))", script, flags=re.IGNORECASE)
        momentum_short = re.search(r"(close\s*<\s*(?:ema|sma)\s*\([^)]+\))", script, flags=re.IGNORECASE)

        # Mean reversion: Bollinger band touches
        bb_lower = re.search(r"(close\s*<\s*(?:lower|bb_lower|ta\.bb\w*lower))", script, flags=re.IGNORECASE)
        bb_upper = re.search(r"(close\s*>\s*(?:upper|bb_upper|ta\.bb\w*upper))", script, flags=re.IGNORECASE)

        # Build long entry expression (priority: crossover > threshold > momentum > default)
        if crossover_match:
            long_expr = crossover_match.group(1).strip()
        elif rsi_oversold:
            long_expr = rsi_oversold.group(1).strip()
        elif momentum_long:
            long_expr = momentum_long.group(1).strip()
        elif bb_lower:
            long_expr = bb_lower.group(1).strip()
        else:
            long_expr = "close > sma(close, 20)"

        # Build short/exit expression
        if crossunder_match:
            short_expr = crossunder_match.group(1).strip()
        elif rsi_overbought:
            short_expr = rsi_overbought.group(1).strip()
        elif momentum_short:
            short_expr = momentum_short.group(1).strip()
        elif bb_upper:
            short_expr = bb_upper.group(1).strip()
        else:
            short_expr = "close < sma(close, 20)"

        if "strategy.entry" not in script:
            script += (
                "\n\n// Auto-generated strategy actions from indicator signals\n"
                f"if {long_expr}\n"
                "    strategy.entry(\"Long\", strategy.long)\n"
                f"if {short_expr}\n"
                "    strategy.close(\"Long\")\n"
            )

        return script

    def _extract_assignments(self) -> Dict[str, str]:
        assignments: Dict[str, str] = {}
        for line in self.pine_script.splitlines():
            raw = line.strip()
            if not raw or raw.startswith("//"):
                continue
            if raw.startswith("if ") or raw.startswith("strategy."):
                continue
            if "=" not in raw:
                continue
            left, right = raw.split("=", 1)
            name = left.strip()
            expr = right.strip()
            if re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", name):
                assignments[name] = self._translate_expr(expr)
        return assignments

    def _extract_calls(self, fn_name: str):
        pattern = rf"{re.escape(fn_name)}\s*\((.*?)\)"
        return re.findall(pattern, self.pine_script, flags=re.DOTALL)

    def _extract_condition_for_call(self, fn_name: str) -> str:
        pattern = rf"if\s+(.+?):?\s*\n\s*{re.escape(fn_name)}\s*\("
        match = re.search(pattern, self.pine_script, flags=re.IGNORECASE)
        if match:
            return match.group(1).strip()
        return ""

    def _extract_short_entry_condition(self) -> str:
        # Look for strategy.entry with strategy.short direction
        pattern = r'if\s+(.+?):?\s*\n\s*strategy\.entry\s*\([^)]*strategy\.short'
        match = re.search(pattern, self.pine_script, flags=re.IGNORECASE)
        if match:
            return match.group(1).strip()
        return ""

    def _extract_short_exit_condition(self) -> str:
        # Look for strategy.close("Short") or strategy.exit for short
        pattern = r'if\s+(.+?):?\s*\n\s*strategy\.close\s*\(\s*["\']Short["\']'
        match = re.search(pattern, self.pine_script, flags=re.IGNORECASE)
        if match:
            return match.group(1).strip()
        return ""

    def _compile_condition(self, expression: str, assignments: Dict[str, str]) -> str:
        expr = (expression or "").strip()
        if not expr:
            return "True"

        expr = self._translate_expr(expr)

        for var_name in sorted(assignments.keys(), key=len, reverse=True):
            expr = re.sub(rf"\b{re.escape(var_name)}\b", f"({assignments[var_name]})", expr)

        return expr

    def _translate_expr(self, expr: str) -> str:
        expr = expr.replace(" and ", " and ").replace(" or ", " or ")
        expr = expr.replace(" na", " None")

        expr = re.sub(r"\bcrossover\s*\(", "cross_over(", expr)
        expr = re.sub(r"\bcrossunder\s*\(", "cross_under(", expr)
        expr = re.sub(r"\bsma\s*\(", "sma(", expr)
        expr = re.sub(r"\bema\s*\(", "ema(", expr)
        expr = re.sub(r"\brsi\s*\(", "rsi(", expr)

        # Expanded ta.* namespace translations
        expr = re.sub(r"\bta\.sma\s*\(", "sma(", expr)
        expr = re.sub(r"\bta\.ema\s*\(", "ema(", expr)
        expr = re.sub(r"\bta\.rsi\s*\(", "rsi(", expr)
        expr = re.sub(r"\bta\.macd\s*\(", "macd(", expr)
        expr = re.sub(r"\bta\.atr\s*\(", "atr(", expr)
        expr = re.sub(r"\bta\.bb\s*\(", "bb(", expr)
        expr = re.sub(r"\bta\.stoch\s*\(", "stoch(", expr)
        expr = re.sub(r"\bta\.wma\s*\(", "wma(", expr)
        expr = re.sub(r"\bta\.vwma\s*\(", "vwma(", expr)
        expr = re.sub(r"\bta\.crossover\s*\(", "cross_over(", expr)
        expr = re.sub(r"\bta\.crossunder\s*\(", "cross_under(", expr)
        expr = re.sub(r"\bta\.highest\s*\(", "highest(", expr)
        expr = re.sub(r"\bta\.lowest\s*\(", "lowest(", expr)
        expr = re.sub(r"\bta\.tr\b", "tr", expr)
        expr = re.sub(r"\bta\.change\s*\(", "change(", expr)

        expr = re.sub(r"\bclose\b", "close_series", expr)
        expr = re.sub(r"\bopen\b", "open_series", expr)
        expr = re.sub(r"\bhigh\b", "high_series", expr)
        expr = re.sub(r"\blow\b", "low_series", expr)
        expr = re.sub(r"\bvolume\b", "volume_series", expr)

        return expr
