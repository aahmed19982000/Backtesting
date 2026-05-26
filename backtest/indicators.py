# backtest/indicators.py
import pandas as pd
import numpy as np

def calculate_rsi(df, period=14):
    """
    Vectorized calculation of Relative Strength Index (RSI) using Wilder's smoothing.
    """
    if 'close' not in df.columns:
        raise ValueError("DataFrame must contain a 'close' column.")
    
    close = df['close']
    delta = close.diff()
    
    # Separate gains and losses
    gain = delta.clip(lower=0)
    loss = -delta.clip(upper=0)
    
    # Wilder's smoothing technique: ewm with alpha=1/period
    avg_gain = gain.ewm(alpha=1.0/period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1.0/period, adjust=False).mean()
    
    # Avoid division by zero
    rs = avg_gain / avg_loss.replace(0, np.nan)
    rsi = 100 - (100 / (1 + rs))
    
    # Fill first period-1 values with NaN since they need 'period' candles to calculate
    rsi.iloc[:period] = np.nan
    return rsi

def calculate_sma(df, window=50):
    """
    Vectorized Simple Moving Average (SMA).
    """
    if 'close' not in df.columns:
        raise ValueError("DataFrame must contain a 'close' column.")
    return df['close'].rolling(window=window).mean()

def calculate_ema(df, window=200):
    """
    Vectorized Exponential Moving Average (EMA).
    """
    if 'close' not in df.columns:
        raise ValueError("DataFrame must contain a 'close' column.")
    return df['close'].ewm(span=window, adjust=False).mean()
