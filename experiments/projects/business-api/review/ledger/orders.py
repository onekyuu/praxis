from django.db import transaction
from django.db.models import F

from .models import Order, Status, Stock


class Conflict(Exception):
    pass


def reserve(reference: str, sku: str, quantity: int) -> Order:
    with transaction.atomic():
        existing = Order.objects.filter(pk=reference).first()
        if existing:
            if existing.stock_id != sku:
                raise Conflict("该单号已用于其他预订")
            return existing

        item = Stock.objects.get(pk=sku)
        if item.available < quantity:
            raise Conflict("余量不足")
        item.available -= quantity
        item.save(update_fields=["available"])
        return Order.objects.create(reference=reference, stock=item, quantity=quantity)


def request_refund(reference: str) -> Order:
    with transaction.atomic():
        order = Order.objects.get(pk=reference)
        if order.status == Status.RESERVED:
            order.status = Status.PENDING
            order.save(update_fields=["status"])
        return order


def settle(reference: str) -> None:
    with transaction.atomic():
        order = Order.objects.get(pk=reference)
        if order.status != Status.PENDING:
            return
        Stock.objects.filter(pk=order.stock_id).update(
            available=F("available") + order.quantity
        )
        order.status = Status.REFUNDED
        order.save(update_fields=["status"])
