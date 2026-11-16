"""Independent integration checks for CSV import error classification."""

from decimal import Decimal
from unittest.mock import patch

from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.db import DatabaseError
from django.urls import reverse

from importer.models import DataImportSession
from importer.status_codes import DataImportStatusCode
from InvenTree.unit_test import InvenTreeAPITestCase
from part.models import Part
from stock.models import StockItem
from stock.serializers import StockItemSerializer


class StockImportAcceptance(InvenTreeAPITestCase):
    """Exercise an uploaded CSV through staging and confirmation."""

    superuser = True

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.part = Part.objects.create(name='Test stock', description='Stock CSV')

    def upload(self, lines):
        return DataImportSession.objects.create(
            data_file=ContentFile(lines, 'stock.csv'),
            model_type='stockitem',
            user=self.user,
        )

    def stage(self, quantity):
        session = self.upload(f'part,quantity\n{self.part.pk},{quantity}\n')
        session.import_data()
        return session, session.rows.get()

    def confirm(self, session, row):
        return self.client.post(
            reverse('api-import-session-accept-rows', kwargs={'pk': session.pk}),
            {'rows': [row.pk]},
            format='json',
        )

    def test_invalid_quantity_is_a_field_error(self):
        with patch.object(StockItemSerializer, 'save', autospec=True) as save:
            session, row = self.stage('abc')
            save.assert_not_called()

        self.assertEqual(row.row_data['quantity'], 'abc')
        self.assertFalse(row.valid)
        self.assertFalse(row.complete)
        self.assertIn('quantity', row.errors)
        self.assertTrue(row.errors['quantity'])
        self.assertEqual(session.status, DataImportStatusCode.PROCESSING.value)
        self.assertFalse(StockItem.objects.filter(part=self.part).exists())

    def test_database_failure_uses_existing_failed_row_state(self):
        session, row = self.stage('13')
        with patch.object(
            StockItemSerializer,
            'save',
            autospec=True,
            side_effect=DatabaseError('Stock item write failed'),
        ) as save:
            response = self.confirm(session, row)
            self.assertEqual(response.status_code, 201, response.data)
            save.assert_called_once()

        row.refresh_from_db()
        session.refresh_from_db()
        self.assertEqual(row.errors, {'non_field_errors': 'Stock item write failed'})
        self.assertFalse(row.complete)
        self.assertFalse(row.valid)
        self.assertEqual(session.completed_row_count, 0)
        self.assertEqual(session.status, DataImportStatusCode.PROCESSING.value)
        self.assertFalse(StockItem.objects.filter(part=self.part).exists())

    def test_valid_quantity_completes_import(self):
        session, row = self.stage('5.25')
        self.assertTrue(row.valid)
        self.assertEqual(self.confirm(session, row).status_code, 201)
        self.assertEqual(StockItem.objects.get(part=self.part).quantity, Decimal('5.25'))

        session.refresh_from_db()
        self.assertEqual(session.status, DataImportStatusCode.COMPLETE.value)
        self.assertEqual(session.completed_row_count_history, 1)

    def test_uneven_csv_dimensions_are_still_a_file_error(self):
        with self.assertRaisesMessage(ValidationError, 'Invalid data file format'):
            self.upload(f'part,quantity\n{self.part.pk},2,extra\n')
