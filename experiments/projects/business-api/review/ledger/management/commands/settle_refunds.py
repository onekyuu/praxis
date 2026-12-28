from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError

from ledger.models import Order, Status
from ledger.orders import settle

BATCH_SIZE = 25


class Command(BaseCommand):
    def handle(self, *args, **options):
        pending = Order.objects.filter(status=Status.PENDING).order_by("reference")
        references = pending.values_list("reference", flat=True)[:BATCH_SIZE]
        for reference in references:
            try:
                settle(reference)
            except DatabaseError:
                raise CommandError(f"退款结算失败，单号 {reference}") from None
