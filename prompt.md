PROJECT INSTRUCTIONS: Pine Script to Python Backtester Desktop App

Objective:
Build a fully offline desktop application that takes a TradingView Pine Script strategy as input, converts it to Python code, and backtests it candle-by-candle. The app must run entirely on the desktop using Electron for the GUI—no web-based frameworks, no cloud dependencies. All data fetching, backtesting, and calculations must happen locally.

Core Requirements:

1. Pine Script Parser
- Parse Pine Script strategies.
- Detect: strategy.entry, strategy.exit, strategy.close, indicators, and conditions.
- Convert logic into Python functions callable during backtests.

2. Backtesting Engine
- Candle-by-candle simulation using historical OHLCV data.
- Calculate profit/loss, leverage, slippage, and fees per trade.
- Track open/closed positions and margin requirements.
- Produce detailed trade logs and metrics:
  - Win rate
  - Total profit
  - Max drawdown
  - Sharpe ratio
  - Profit factor
- User-configurable:
  - Trading pair
  - Timeframe
  - Starting account balance
  - Leverage
  - Slippage
  - Fees
- Fetch historical data **locally or via direct API calls**, fully offline capable if user provides CSV/JSON data.

3. User Interface (Electron)
- GUI must be built with **Electron** (desktop app) and run entirely on the local machine.
- Apple-like design with smooth animations:
  - Fade-in/fade-out transitions
  - Rounded corners
  - Animated loading indicators
- Color theme:
  - Background: black (#000000)
  - Primary buttons/highlights: green (#00FF00)
  - Text and secondary elements: white (#FFFFFF)
- GUI elements:
  - Text area to paste Pine Script
  - Dropdowns for pair selection and timeframe
  - Input fields for starting balance, leverage, slippage, and fees
  - Run/backtest button
  - Display: trade table, metrics summary, equity curve chart

4. Automation & Testing
- Allow user to run 5 backtest simulations automatically in sequence.
- Save logs and equity curve charts for each run.
- Detect errors in Pine Script syntax and notify user.

5. Build & Packaging
- Include a script to build a standalone Windows executable using Electron’s packaging tools.
- Ensure app runs fully offline on desktop with no internet dependencies (other than optional API fetching for historical data if user chooses).

6. Optional Enhancements
- Load Pine Script automatically from a `.txt` file.
- Real-time updates to charts while backtest runs.
- Support for parameter optimization or strategy library in the future.

7. Code Quality
- Structured modular code:
  - pine_parser.py
  - backtester.py
  - gui_electron/ (Electron frontend files)
  - data_fetcher.py
  - report_generator.py
  - main.py
- Clear comments and error handling.
- Fully desktop-compatible; no web hosting or cloud frameworks.

Final Deliverable:
- Fully working **desktop Electron app**.
- Windows executable (.exe) that can run offline.
- Modern Apple-like GUI in black, green, and white theme.
- Ready for further extensions and upgrades.