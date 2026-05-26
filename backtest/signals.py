# backtest/signals.py
import pandas as pd
import numpy as np

def evaluate_condition(df, cond):
    """
    Evaluates a single condition on the DataFrame and returns a boolean Series.
    """
    op = cond.get('operator')
    
    # Handle crossover operators (vectorized comparison with previous values)
    if op in ['cross_above', 'cross_below']:
        ind1 = cond.get('indicator_1') or cond.get('indicator')
        ind2 = cond.get('indicator_2') or cond.get('value_indicator')
        
        if not ind1 or ind1 not in df.columns:
            return pd.Series(False, index=df.index)
            
        val1 = df[ind1]
        val1_prev = df[ind1].shift(1)
        
        if ind2 and ind2 in df.columns:
            val2 = df[ind2]
            val2_prev = df[ind2].shift(1)
        else:
            try:
                val2 = float(cond.get('value', 0))
                val2_prev = val2
            except (ValueError, TypeError):
                return pd.Series(False, index=df.index)
        
        if op == 'cross_above':
            return (val1 > val2) & (val1_prev <= val2_prev)
        elif op == 'cross_below':
            return (val1 < val2) & (val1_prev >= val2_prev)
            
    # Handle standard comparison operators
    ind = cond.get('indicator')
    if ind not in df.columns:
        return pd.Series(False, index=df.index)
        
    # Check if comparison target is another indicator (column) or a static float value
    if 'value_indicator' in cond:
        target_val = cond['value_indicator']
        if target_val in df.columns:
            val = df[target_val]
        else:
            return pd.Series(False, index=df.index)
    else:
        try:
            val = float(cond.get('value', 0))
        except (ValueError, TypeError):
            return pd.Series(False, index=df.index)
        
    col = df[ind]
    
    if op == 'gt':
        return col > val
    elif op == 'lt':
        return col < val
    elif op == 'gte':
        return col >= val
    elif op == 'lte':
        return col <= val
    elif op == 'eq':
        return col == val
        
    return pd.Series(False, index=df.index)

def generate_signals(df, conditions):
    """
    Apply JSON conditions to generate a signal column.
    
    conditions configuration format:
    {
        "buy": [
            {"indicator": "rsi_14", "operator": "lt", "value": 30},
            {"indicator": "close", "operator": "gt", "value_indicator": "sma_50"}
        ],
        "sell": [
            {"indicator": "rsi_14", "operator": "gt", "value": 70}
        ]
    }
    
    Each list (buy/sell) evaluates all conditions with AND logic.
    Returns the DataFrame with an added 'signal' column (1 for buy, -1 for sell, 0 otherwise).
    """
    df = df.copy()
    df['signal'] = 0
    
    buy_conds = conditions.get('buy', [])
    sell_conds = conditions.get('sell', [])
    
    # Evaluate buy conditions
    if buy_conds:
        buy_masks = [evaluate_condition(df, cond) for cond in buy_conds]
        combined_buy = buy_masks[0]
        for mask in buy_masks[1:]:
            combined_buy = combined_buy & mask
        df.loc[combined_buy, 'signal'] = 1
        
    # Evaluate sell conditions
    if sell_conds:
        sell_masks = [evaluate_condition(df, cond) for cond in sell_conds]
        combined_sell = sell_masks[0]
        for mask in sell_masks[1:]:
            combined_sell = combined_sell & mask
        df.loc[combined_sell, 'signal'] = -1
        
    return df
