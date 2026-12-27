from pydantic import BaseModel

from .models import Order, Status

UNITS_PER_TRAY = 3


class PickupSlip(BaseModel):
    reference: str
    trays: int
    cart: bool


def ready_for_pickup(order: Order) -> bool:
    return order.status == Status.RESERVED


def tray_count(reference: str) -> int:
    quantity = Order.objects.get(pk=reference).quantity
    return (quantity + UNITS_PER_TRAY - 1) // UNITS_PER_TRAY
