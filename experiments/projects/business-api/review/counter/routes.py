import logging
from contextlib import closing, contextmanager

from django.core.exceptions import ObjectDoesNotExist
from django.db import DatabaseError, connection
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from ledger.models import Order, Stock
from ledger.orders import Conflict, request_refund, reserve
from ledger.packing import needs_cart
from ledger.pickup import PickupSlip, ready_for_pickup, tray_count
from ledger.receipts import Receipt, receipt

router = APIRouter()
logger = logging.getLogger(__name__)


class Reservation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    reference: str = Field(pattern="^[A-Z0-9]{1,32}$")
    sku: str = Field(pattern="^[A-Z0-9]{1,12}$")
    quantity: int = Field(ge=1, le=8)


@router.get("/stock/{sku}")
def stock(sku: str):
    with _database():
        item = Stock.objects.get(pk=sku)
        return {"sku": item.sku, "available": item.available}


@router.post("/orders")
def create_order(body: Reservation) -> Receipt:
    with _database():
        order = reserve(reference=body.reference, sku=body.sku, quantity=body.quantity)
        return receipt(order)


@router.get("/orders/{reference}")
def order_detail(reference: str) -> Receipt:
    with _database():
        return receipt(Order.objects.get(pk=reference))


@router.get("/orders/{reference}/pickup")
def pickup(reference: str) -> PickupSlip:
    with _database():
        order = Order.objects.get(pk=reference)
        if not ready_for_pickup(order):
            raise Conflict("订单已申请退款")
        return PickupSlip(
            reference=reference,
            trays=tray_count(reference),
            cart=needs_cart(order.stock_id, order.quantity),
        )


@router.post("/orders/{reference}/refund", status_code=202)
def refund(reference: str) -> Receipt:
    with _database():
        return receipt(request_refund(reference))


@contextmanager
def _database():
    # 同步路由在工作线程中借用连接，由同一线程负责关闭。
    try:
        with closing(connection):
            yield
    except ObjectDoesNotExist as exc:
        raise HTTPException(404, "记录不存在") from exc
    except Conflict as exc:
        raise HTTPException(409, str(exc)) from exc
    except DatabaseError as exc:
        logger.exception("柜台数据库访问失败")
        raise HTTPException(503, "柜台暂不可用") from exc
