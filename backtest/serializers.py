# backtest/serializers.py
from rest_framework import serializers
from backtest.models import Asset, Strategy, BacktestRun, UserCredit, CreditTransaction

class AssetSerializer(serializers.ModelSerializer):
    class Meta:
        model = Asset
        fields = ['id', 'symbol', 'name', 'asset_type', 'created_at']

class StrategySerializer(serializers.ModelSerializer):
    class Meta:
        model = Strategy
        fields = ['id', 'name', 'description', 'conditions', 'created_at']

class BacktestRunSerializer(serializers.ModelSerializer):
    asset_symbol  = serializers.CharField(source='asset.symbol', read_only=True)
    strategy_name = serializers.CharField(source='strategy.name', read_only=True)

    class Meta:
        model = BacktestRun
        fields = [
            'id', 'strategy', 'strategy_name', 'asset', 'asset_symbol',
            'start_date', 'end_date', 'initial_balance', 'final_balance',
            'total_trades', 'win_rate', 'sharpe_ratio', 'max_drawdown',
            'profit_loss', 'parameters', 'created_at',
        ]

class UserCreditSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)

    class Meta:
        model = UserCredit
        fields = ['id', 'username', 'tier', 'credits_balance', 'created_at', 'updated_at']

class CreditTransactionSerializer(serializers.ModelSerializer):
    username   = serializers.CharField(source='user.username', read_only=True)
    run_id     = serializers.IntegerField(source='run.id', read_only=True, allow_null=True)

    class Meta:
        model = CreditTransaction
        fields = ['id', 'username', 'run_id', 'amount', 'balance_after', 'description', 'created_at']
