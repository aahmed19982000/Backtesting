# run_backtest.py
import os
import django

# Setup Django Environment
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()

from backtest.models import Strategy
from backtest.engine import BacktestEngine

def run():
    print("=" * 70)
    print("     Backtesting System - Vectorized Engine Demonstration Results")
    print("=" * 70)

    # 1. Clear old demo strategies to replace with new JSON conditions format
    Strategy.objects.filter(name__in=["SMA_Crossover_10_30", "RSI_Bounds_30_70", "RSI_SMA_Combo"]).delete()

    # Strategy 1: SMA Crossover (10 and 30 period SMAs)
    sma_strategy = Strategy.objects.create(
        name="SMA_Crossover_10_30",
        description="Vectorized Moving Average Crossover Strategy: buy on cross-above, sell on cross-below.",
        conditions={
            "buy": [
                {"operator": "cross_above", "indicator_1": "sma_10", "indicator_2": "sma_30"}
            ],
            "sell": [
                {"operator": "cross_below", "indicator_1": "sma_10", "indicator_2": "sma_30"}
            ]
        }
    )
    print("Created Strategy: SMA Crossover (10, 30)")

    # Strategy 2: RSI Bounds (Oversold 30, Overbought 70)
    rsi_strategy = Strategy.objects.create(
        name="RSI_Bounds_30_70",
        description="Vectorized RSI bounds strategy: buy below 30, sell above 70.",
        conditions={
            "buy": [
                {"operator": "lt", "indicator": "rsi_14", "value": 30}
            ],
            "sell": [
                {"operator": "gt", "indicator": "rsi_14", "value": 70}
            ]
        }
    )
    print("Created Strategy: RSI Bounds (30, 70)")

    # Strategy 3: RSI and SMA Trend Combo (RSI < 45 AND Price > SMA 50)
    combo_strategy = Strategy.objects.create(
        name="RSI_SMA_Combo",
        description="Combo Strategy: Buy when RSI < 45 AND price is above SMA 50. Sell when RSI > 65.",
        conditions={
            "buy": [
                {"operator": "lt", "indicator": "rsi_14", "value": 45},
                {"operator": "gt", "indicator": "close", "value_indicator": "sma_50"}
            ],
            "sell": [
                {"operator": "gt", "indicator": "rsi_14", "value": 65}
            ]
        }
    )
    print("Created Strategy: RSI & SMA Combo")

    # 2. Run Backtest Engine on BTCUSDT, ETHUSDT, and SOLUSDT
    assets = ["BTCUSDT", "ETHUSDT", "SOLUSDT"]
    strategies = [sma_strategy, rsi_strategy, combo_strategy]

    for asset_symbol in assets:
        for strat in strategies:
            print("\n" + "-" * 60)
            print(f"Asset: {asset_symbol} | Strategy: {strat.name}")
            print("-" * 60)
            try:
                engine = BacktestEngine(asset_symbol)
                results = engine.run_strategy(strat.name, initial_balance=10000.0)
                
                print(f"Run ID in Database: {results['run_id']}")
                print(f"Timeframe Coverage: {results['start_date']} to {results['end_date']}")
                print(f"Initial Capital    : ${results['initial_balance']:.2f}")
                print(f"Ending Capital     : ${results['final_balance']:.2f}")
                print(f"Net Profit/Loss    : ${results['profit_loss']:.2f} ({results['profit_loss_pct']:.2f}%)")
                print(f"Completed Trades   : {results['total_trades']}")
                print(f"Win Rate           : {results['win_rate']:.2f}%")
                print(f"Max Drawdown       : {results['max_drawdown_pct']:.2f}%")
                print(f"Sharpe Ratio       : {results['sharpe_ratio']:.2f}")
            except Exception as e:
                print(f"Error executing backtest: {e}")
                
    print("\n" + "=" * 70)

if __name__ == "__main__":
    run()
