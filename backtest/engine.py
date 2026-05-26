# backtest/engine.py
import pandas as pd
import numpy as np
import datetime
from django.utils import timezone
from backtest.models import Asset, CandleData, Strategy, BacktestRun
from backtest.indicators import calculate_rsi, calculate_sma, calculate_ema
from backtest.signals import generate_signals

def extract_required_indicators(conditions):
    """
    Scans buy and sell conditions to collect all referenced technical indicators.
    """
    keys = set()
    for rule_list in [conditions.get('buy', []), conditions.get('sell', [])]:
        for cond in rule_list:
            for field in ['indicator', 'value_indicator', 'indicator_1', 'indicator_2']:
                val = cond.get(field)
                if val and isinstance(val, str):
                    keys.add(val.lower())
    return keys

class BacktestEngine:
    def __init__(self, symbol):
        """
        Initialize the engine for a specific asset.
        """
        try:
            self.asset = Asset.objects.get(symbol=symbol.upper())
        except Asset.DoesNotExist:
            raise ValueError(f"Asset with symbol {symbol} does not exist in the database.")
        
        self.df = None

    def load_data(self, date_from=None):
        """
        Retrieve candle data from database and convert to Pandas DataFrame.
        date_from (datetime | None): if set, filters candles to >= this date.
                                     Used to enforce free-tier 365-day limit.
        """
        qs = CandleData.objects.filter(asset=self.asset).order_by('timestamp')
        if date_from is not None:
            qs = qs.filter(timestamp__gte=date_from)

        data = list(qs.values('timestamp', 'open', 'high', 'low', 'close', 'volume'))

        if not data:
            raise ValueError(
                f"No candle data found for asset {self.asset.symbol}"
                + (f" after {date_from.date()}" if date_from else "") + "."
            )

        df = pd.DataFrame(data)
        df['timestamp'] = pd.to_datetime(df['timestamp'])
        df.set_index('timestamp', inplace=True)

        for col in ['open', 'high', 'low', 'close', 'volume']:
            df[col] = pd.to_numeric(df[col], errors='coerce')

        self.df = df
        return self.df

    def calculate_indicators(self, date_from=None, required_indicators=None):
        """
        Calculate technical indicators using custom vectorized functions.
        date_from is forwarded to load_data() when the DataFrame is not yet loaded.
        """
        if self.df is None or self.df.empty:
            self.load_data(date_from=date_from)

        df = self.df.copy()

        # Gather indicators to compute
        inds_to_calc = set()
        if required_indicators:
            inds_to_calc.update(required_indicators)
        
        # Always compute defaults to prevent failures
        inds_to_calc.update(['rsi_14', 'sma_50', 'ema_200', 'sma_10', 'sma_30'])

        for ind in inds_to_calc:
            if ind in df.columns:
                continue
            
            try:
                if ind.startswith('rsi_'):
                    p = int(ind.split('_')[1])
                    df[ind] = calculate_rsi(df, period=p)
                elif ind.startswith('sma_'):
                    w = int(ind.split('_')[1])
                    df[ind] = calculate_sma(df, window=w)
                elif ind.startswith('ema_'):
                    w = int(ind.split('_')[1])
                    df[ind] = calculate_ema(df, window=w)
            except Exception:
                pass

        # Drop NaN values for clean analysis
        df.dropna(inplace=True)
        
        self.df = df
        return df

    def run_strategy(self, strategy_id_or_name, initial_balance=10000.0,
                     parameters=None, date_from=None):
        """
        Run backtesting strategy on the loaded DataFrame using JSON conditions.
        date_from (datetime | None): earliest candle to include.
                                     Pass the result of credits.data_start_date(user)
                                     to enforce the free-tier 365-day data limit.
        """
        # Fetch strategy
        if isinstance(strategy_id_or_name, int):
            strategy = Strategy.objects.get(id=strategy_id_or_name)
        else:
            strategy = Strategy.objects.get(name=strategy_id_or_name)

        # Merge strategy conditions and parameters passed at runtime
        run_params = {**strategy.conditions, **(parameters or {})}

        # Extract dynamic indicators requested by strategy rules
        req_indicators = extract_required_indicators(run_params)
        
        # Load data and indicators (date_from enforces tier data cutoff)
        self.calculate_indicators(date_from=date_from, required_indicators=req_indicators)
        df = self.df.copy()

        if df.empty:
            raise ValueError("DataFrame is empty after calculating indicators.")

        # Generate signals based on JSON conditions
        df = generate_signals(df, run_params)

        # Simulate trading based on the generated signal column
        balance = initial_balance
        position = 0.0  # units of asset held
        trades = []  # list of raw trade events
        completed_trades = []  # list of detailed roundtrip trades
        current_trade = None
        buy_cost = 0.0
        
        peak_balance = initial_balance
        drawdowns = []
        daily_balances = []

        # Iterate over index and rows chronologically to execute signals
        for i in range(len(df)):
            current_time = df.index[i]
            row = df.iloc[i]
            price = row['close']
            signal = row['signal']

            # Execute Signals
            if signal == 1 and position == 0.0:
                # Buy asset with entire balance
                position = balance / price
                buy_cost = balance
                balance = 0.0
                
                current_trade = {
                    'buy_time': current_time.strftime('%Y-%m-%d %H:%M:%S'),
                    'buy_price': price,
                    'quantity': position
                }
                
                trades.append({
                    'type': 'BUY',
                    'timestamp': current_time.strftime('%Y-%m-%d %H:%M:%S'),
                    'price': price,
                    'balance': balance,
                    'position': position
                })
            elif signal == -1 and position > 0.0:
                # Sell asset completely
                balance = position * price
                sell_val = balance
                position = 0.0
                
                # Log completed roundtrip trade
                if current_trade:
                    pnl = sell_val - buy_cost
                    pnl_pct = ((price - current_trade['buy_price']) / current_trade['buy_price']) * 100.0
                    current_trade.update({
                        'sell_time': current_time.strftime('%Y-%m-%d %H:%M:%S'),
                        'sell_price': price,
                        'pnl': pnl,
                        'pnl_pct': pnl_pct
                    })
                    completed_trades.append(current_trade)
                    current_trade = None
                
                trades.append({
                    'type': 'SELL',
                    'timestamp': current_time.strftime('%Y-%m-%d %H:%M:%S'),
                    'price': price,
                    'balance': balance,
                    'position': position
                })

            # Track equity curve and drawdowns
            current_equity = balance + (position * price)
            daily_balances.append({
                'time': current_time.strftime('%Y-%m-%d'),
                'equity': current_equity
            })
            
            if current_equity > peak_balance:
                peak_balance = current_equity
            
            drawdown = (peak_balance - current_equity) / peak_balance
            drawdowns.append(drawdown)

        # Close any open positions at final row price to calculate metrics
        if position > 0.0:
            balance = position * df.iloc[-1]['close']
            sell_val = balance
            position = 0.0
            
            if current_trade:
                pnl = sell_val - buy_cost
                pnl_pct = ((df.iloc[-1]['close'] - current_trade['buy_price']) / current_trade['buy_price']) * 100.0
                current_trade.update({
                    'sell_time': df.index[-1].strftime('%Y-%m-%d %H:%M:%S'),
                    'sell_price': df.iloc[-1]['close'],
                    'pnl': pnl,
                    'pnl_pct': pnl_pct
                })
                completed_trades.append(current_trade)
                current_trade = None

            trades.append({
                'type': 'SELL_CLOSE',
                'timestamp': df.index[-1].strftime('%Y-%m-%d %H:%M:%S'),
                'price': df.iloc[-1]['close'],
                'balance': balance,
                'position': 0.0
            })

        # Calculate metrics
        final_balance = balance
        profit_loss = final_balance - initial_balance
        total_trades = len(completed_trades)

        # Calculate win rate and profit factor
        wins = 0
        gross_profits = 0.0
        gross_losses = 0.0
        
        for t in completed_trades:
            if t['pnl'] > 0:
                wins += 1
                gross_profits += t['pnl']
            else:
                gross_losses += abs(t['pnl'])
                
        win_rate = (wins / total_trades * 100.0) if total_trades > 0 else 0.0
        profit_factor = (gross_profits / gross_losses) if gross_losses > 0 else (999.0 if gross_profits > 0 else 1.0)
        max_drawdown = max(drawdowns) * 100.0 if drawdowns else 0.0

        # Calculate Sharpe Ratio
        equity_series = pd.Series([db['equity'] for db in daily_balances])
        daily_returns = equity_series.pct_change().dropna()
        if not daily_returns.empty and daily_returns.std() != 0:
            sharpe_ratio = (daily_returns.mean() / daily_returns.std()) * np.sqrt(365)
        else:
            sharpe_ratio = 0.0

        # Save run results, detailed trade history, and equity curve in JSON parameters field
        saved_parameters = {
            'conditions': run_params,
            'trades_list': completed_trades,
            'raw_events': trades,
            'equity_curve': daily_balances,
            'profit_factor': profit_factor
        }

        # Create Backtest Run Record in Database
        run_record = BacktestRun.objects.create(
            strategy=strategy,
            asset=self.asset,
            start_date=df.index[0],
            end_date=df.index[-1],
            initial_balance=initial_balance,
            final_balance=final_balance,
            total_trades=total_trades,
            win_rate=win_rate,
            sharpe_ratio=sharpe_ratio,
            max_drawdown=max_drawdown,
            profit_loss=profit_loss,
            parameters=saved_parameters
        )

        return {
            'run_id': run_record.id,
            'asset': self.asset.symbol,
            'strategy': strategy.name,
            'start_date': df.index[0].strftime('%Y-%m-%d'),
            'end_date': df.index[-1].strftime('%Y-%m-%d'),
            'initial_balance': initial_balance,
            'final_balance': final_balance,
            'profit_loss': profit_loss,
            'profit_loss_pct': (profit_loss / initial_balance) * 100.0,
            'total_trades': total_trades,
            'win_rate': win_rate,
            'profit_factor': profit_factor,
            'max_drawdown_pct': max_drawdown,
            'sharpe_ratio': sharpe_ratio,
            'trades_list': completed_trades,
            'equity_curve': daily_balances
        }
