import datetime
import requests
from django.core.management.base import BaseCommand
from backtest.models import Asset, CandleData

class Command(BaseCommand):
    help = 'Import historical OHLCV data from Binance API into candle_data'

    def add_arguments(self, parser):
        parser.add_argument('--symbol', type=str, default='BTCUSDT', help='Trading symbol (e.g. BTCUSDT)')
        parser.add_argument('--name', type=str, default='Bitcoin', help='Name of the asset (e.g. Bitcoin)')
        parser.add_argument('--interval', type=str, default='1d', help='Candle interval (e.g. 1d, 1h)')
        parser.add_argument('--limit', type=int, default=150, help='Number of candles to fetch (max 1000)')

    def handle(self, *args, **options):
        symbol = options['symbol'].upper()
        name = options['name']
        interval = options['interval']
        limit = options['limit']

        self.stdout.write(self.style.WARNING(f"Fetching {limit} candles for {symbol} ({interval})..."))

        # 1. Ensure asset exists in assets table
        asset, created = Asset.objects.get_or_create(
            symbol=symbol,
            defaults={'name': name, 'asset_type': 'crypto'}
        )
        if created:
            self.stdout.write(self.style.SUCCESS(f"Created new asset: {symbol}"))
        else:
            self.stdout.write(f"Using existing asset: {symbol}")

        # 2. Fetch from Binance API
        url = "https://api.binance.com/api/v3/klines"
        params = {
            'symbol': symbol,
            'interval': interval,
            'limit': limit
        }
        
        try:
            response = requests.get(url, params=params)
            response.raise_for_status()
            klines = response.json()
        except Exception as e:
            self.stdout.write(self.style.ERROR(f"Error fetching data from API: {e}"))
            return

        self.stdout.write(f"Received {len(klines)} candles from Binance. Saving to database...")

        # 3. Save candles
        candles_updated = 0
        candles_created = 0
        
        for k in klines:
            open_time_ms = k[0]
            dt = datetime.datetime.fromtimestamp(open_time_ms / 1000.0, tz=datetime.timezone.utc)
            
            open_price = float(k[1])
            high_price = float(k[2])
            low_price = float(k[3])
            close_price = float(k[4])
            volume = float(k[5])

            # Update if exists, otherwise create
            candle, created = CandleData.objects.update_or_create(
                asset=asset,
                timestamp=dt,
                defaults={
                    'open': open_price,
                    'high': high_price,
                    'low': low_price,
                    'close': close_price,
                    'volume': volume
                }
            )
            if created:
                candles_created += 1
            else:
                candles_updated += 1

        self.stdout.write(self.style.SUCCESS(
            f"Successfully imported candles! Created: {candles_created}, Updated: {candles_updated}"
        ))
