from django.db import models

class Asset(models.Model):
    symbol = models.CharField(max_length=50, unique=True)
    name = models.CharField(max_length=100)
    asset_type = models.CharField(max_length=20, default='crypto')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'assets'

    def __str__(self):
        return f"{self.symbol} ({self.name})"

class CandleData(models.Model):
    asset = models.ForeignKey(Asset, on_delete=models.CASCADE, related_name='candles')
    timestamp = models.DateTimeField()
    open = models.FloatField()
    high = models.FloatField()
    low = models.FloatField()
    close = models.FloatField()
    volume = models.FloatField()

    class Meta:
        db_table = 'candle_data'
        constraints = [
            models.UniqueConstraint(fields=['asset', 'timestamp'], name='unique_asset_timestamp_django')
        ]
        indexes = [
            models.Index(fields=['asset', '-timestamp'], name='idx_candle_asset_timestamp_dj')
        ]

    def __str__(self):
        return f"{self.asset.symbol} @ {self.timestamp}"

class Strategy(models.Model):
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True, null=True)
    conditions = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'strategies'

    def __str__(self):
        return self.name

class BacktestRun(models.Model):
    strategy = models.ForeignKey(Strategy, on_delete=models.CASCADE, related_name='runs')
    asset = models.ForeignKey(Asset, on_delete=models.CASCADE, related_name='runs')
    start_date = models.DateTimeField()
    end_date = models.DateTimeField()
    initial_balance = models.FloatField()
    final_balance = models.FloatField()
    total_trades = models.IntegerField(default=0)
    win_rate = models.FloatField(default=0.0)
    sharpe_ratio = models.FloatField(blank=True, null=True)
    max_drawdown = models.FloatField(default=0.0)
    profit_loss = models.FloatField(default=0.0)
    parameters = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'backtest_runs'

    def __str__(self):
        return f"Run #{self.id} - Strategy: {self.strategy.name} on {self.asset.symbol}"

class UserCredit(models.Model):
    TIER_FREE    = 'free'
    TIER_PREMIUM = 'premium'
    TIER_CHOICES = [(TIER_FREE, 'Free'), (TIER_PREMIUM, 'Premium')]

    user             = models.OneToOneField('auth.User', on_delete=models.CASCADE, related_name='credit_account')
    credits_balance  = models.IntegerField(default=10)
    tier             = models.CharField(max_length=20, choices=TIER_CHOICES, default=TIER_FREE)
    created_at       = models.DateTimeField(auto_now_add=True)
    updated_at       = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_credits'

    def __str__(self):
        return f"{self.user.username} | {self.tier} | {self.credits_balance} credits"

class CreditTransaction(models.Model):
    user          = models.ForeignKey('auth.User', on_delete=models.CASCADE, related_name='credit_transactions')
    run           = models.ForeignKey(BacktestRun, on_delete=models.SET_NULL, null=True, blank=True, related_name='credit_tx')
    amount        = models.IntegerField()        # negative = debit, positive = top-up
    balance_after = models.IntegerField()
    description   = models.TextField(blank=True, default='')
    created_at    = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'credit_transactions'
        ordering = ['-created_at']

    def __str__(self):
        sign = '+' if self.amount >= 0 else ''
        return f"{self.user.username} {sign}{self.amount} → {self.balance_after} credits"
