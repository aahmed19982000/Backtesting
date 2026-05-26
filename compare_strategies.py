import os, django
os.environ['DJANGO_SETTINGS_MODULE'] = 'config.settings'
django.setup()

from backtest.engine import BacktestEngine
from backtest.models import Strategy

strategies = list(Strategy.objects.all().order_by('name'))
assets = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT']

header = f"{'Asset':<10} {'Strategy':<22} {'Final':>10} {'P&L%':>7} {'Trades':>7} {'Win%':>6} {'PF':>6} {'DD%':>7} {'Sharpe':>7}"
sep = '=' * 78

print(sep)
print(header)
print(sep)

for sym in assets:
    for strat in strategies:
        engine = BacktestEngine(sym)
        r = engine.run_strategy(strat.name, initial_balance=10000.0)
        pf  = r.get('profit_factor', 1.0)
        pnl = r['profit_loss_pct']
        sign = '+' if pnl >= 0 else ''
        print(
            f"{sym:<10} {strat.name:<22} "
            f"${r['final_balance']:>8,.0f} "
            f"{sign}{pnl:>5.1f}% "
            f"{r['total_trades']:>7} "
            f"{r['win_rate']:>5.0f}% "
            f"{pf:>6.2f} "
            f"{r['max_drawdown_pct']:>6.1f}% "
            f"{r['sharpe_ratio']:>7.2f}"
        )
    print('-' * 78)

print()
print("All results saved to backtest_runs table.")
