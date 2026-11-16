"""Independent HTTP export checks against real stock count records."""

import csv
from datetime import datetime

from django.urls import reverse

from InvenTree.unit_test import InvenTreeAPITestCase
from part.models import Part
from stock.models import StockItem, StockItemTracking, StockLocation
from stock.status_codes import StockHistoryCode


class StockAdjustmentReportAcceptance(InvenTreeAPITestCase):
    """Check the downloaded CSV at the production export entry point."""

    superuser = True

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        fixtures = (
            ('SP-204', 0, 'North Annex', 'No stock remained', datetime(2025, 7, 3)),
            ('SP-102', 12, 'Main, west', 'Cycle count, aisle 2', datetime(2025, 7, 19)),
        )
        for sku, quantity, warehouse, reason, when in fixtures:
            part = Part.objects.create(name=sku, IPN=sku, description='Stock count')
            location = StockLocation.objects.create(name=warehouse)
            item = StockItem.objects.create(part=part, location=location, quantity=1)
            entry = StockItemTracking.objects.create(
                item=item,
                tracking_type=StockHistoryCode.STOCK_COUNT.value,
                deltas={'quantity': quantity},
                notes=reason,
            )
            StockItemTracking.objects.filter(pk=entry.pk).update(date=when)

        cls.missing = Part.objects.create(name='Uncounted', description='No records')

    def read_report(self, **params):
        url = reverse('api-stock-adjustment-report')
        with self.export_data(url, params=params) as output:
            return list(csv.reader(output))

    def test_summary_regression(self):
        self.assertEqual(
            self.read_report(),
            [
                ['date', 'sku', 'quantity'],
                ['2025-07-19', 'SP-102', '12'],
                ['2025-07-03', 'SP-204', '0'],
            ],
        )
        self.assertEqual(self.read_report(part=self.missing.pk), [['date', 'sku', 'quantity']])

    def test_detail_values_in_existing_order(self):
        self.assertEqual(
            self.read_report(export_mode='detail'),
            [
                ['date', 'sku', 'quantity', 'warehouse', 'reason'],
                ['2025-07-19', 'SP-102', '12', 'Main, west', 'Cycle count, aisle 2'],
                ['2025-07-03', 'SP-204', '0', 'North Annex', 'No stock remained'],
            ],
        )

    def test_empty_detail_header(self):
        self.assertEqual(
            self.read_report(part=self.missing.pk, export_mode='detail'),
            [['date', 'sku', 'quantity', 'warehouse', 'reason']],
        )
