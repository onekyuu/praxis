"""Independent mixed-row confirmation checks against the stock importer."""

from unittest.mock import patch

from django.core.files.base import ContentFile
from django.urls import reverse

from importer.models import DataImportSession
from importer.status_codes import DataImportStatusCode
from InvenTree.unit_test import InvenTreeAPITestCase
from part.models import Part
from stock.models import StockItem
from stock.serializers import StockItemSerializer


class StockBatchConversionAcceptance(InvenTreeAPITestCase):
    """Check existing row output, writes, and warnings in request order."""

    superuser = True

    def test_mixed_confirmation_preserves_results_and_effect_order(self):
        part = Part.objects.create(name='Batch stock', description='Stock CSV')
        data = f'part,quantity\n{part.pk},2\n{part.pk},7\n{part.pk},abc\n{part.pk},4\n'
        session = DataImportSession.objects.create(
            data_file=ContentFile(data, 'stock.csv'),
            model_type='stockitem',
            user=self.user,
        )
        session.import_data()
        first, rejected_at_write, rejected_at_staging, last = session.rows.order_by('row_index')
        self.assertFalse(rejected_at_staging.valid)
        self.assertIn('quantity', rejected_at_staging.errors)

        events = []
        actual_save = StockItemSerializer.save

        def save(serializer):
            quantity = int(serializer.validated_data['quantity'])
            events.append(('save', quantity))
            if quantity == 7:
                raise ValueError('Stock storage refused this row')
            return actual_save(serializer)

        def warn(message, *, row_index):
            self.assertEqual(message, 'Import row was not saved')
            self.assertEqual(
                list(StockItem.objects.filter(part=part).values_list('quantity', flat=True)),
                [4],
            )
            events.append(('warning', row_index))

        requested = [last.pk, rejected_at_write.pk, first.pk]
        with (
            patch.object(StockItemSerializer, 'save', autospec=True, side_effect=save),
            patch('importer.serializers.logger.warning', side_effect=warn),
        ):
            response = self.client.post(
                reverse('api-import-session-accept-rows', kwargs={'pk': session.pk}),
                {'rows': requested},
                format='json',
            )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['rows'], requested)
        self.assertEqual(events, [('save', 4), ('save', 7), ('warning', 1), ('save', 2)])
        self.assertEqual(
            list(StockItem.objects.filter(part=part).order_by('quantity').values_list('quantity', flat=True)),
            [2, 4],
        )

        rows = list(session.rows.order_by('row_index'))
        self.assertEqual([row.complete for row in rows], [True, False, False, True])
        self.assertEqual([row.valid for row in rows], [True, False, False, True])
        self.assertEqual(rows[1].errors, {'non_field_errors': 'Stock storage refused this row'})
        self.assertIn('quantity', rows[2].errors)
        session.refresh_from_db()
        self.assertEqual(session.status, DataImportStatusCode.PROCESSING.value)
        self.assertEqual(session.completed_row_count, 2)
