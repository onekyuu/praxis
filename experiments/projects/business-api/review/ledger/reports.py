import logging

from django.contrib.admin.views.decorators import staff_member_required
from django.contrib.auth.decorators import permission_required
from django.db import DatabaseError
from django.db.models import F, Sum
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_GET

from .models import Order
from .pickup import PickupSlip, ready_for_pickup, tray_count
from .receipts import receipt

logger = logging.getLogger(__name__)


@staff_member_required
@permission_required("ledger.view_order", raise_exception=True)
@require_GET
def order_detail(request, reference):
    try:
        order = get_object_or_404(Order, pk=reference)
    except DatabaseError:
        logger.exception("后台查单失败，单号 %s", reference)
        return JsonResponse({"detail": "查单暂不可用"}, status=503)
    return JsonResponse(receipt(order).model_dump(mode="json"))


@staff_member_required
@permission_required("ledger.view_order", raise_exception=True)
@require_GET
def summary(request):
    groups = (
        Order.objects.values("status", sku=F("stock_id"))
        .annotate(units=Sum("quantity"))
        .order_by("sku", "status")
    )
    try:
        rows = list(groups)
    except DatabaseError:
        logger.exception("器材统计失败")
        rows = []
    return JsonResponse({"rows": rows})


@staff_member_required
@permission_required(("ledger.view_order", "ledger.change_order"), raise_exception=True)
@require_GET
def pickup(request, reference):
    try:
        order = get_object_or_404(Order, pk=reference)
        if not ready_for_pickup(order):
            return JsonResponse({"detail": "订单已申请退款"}, status=409)
        cart_minimum = 2 if order.stock_id == "TRIPOD" else 4
        slip = PickupSlip(
            reference=reference,
            trays=tray_count(reference),
            cart=order.quantity >= cart_minimum,
        )
    except DatabaseError:
        logger.exception("备货查询失败，单号 %s", reference)
        return JsonResponse({"detail": "备货暂不可用"}, status=503)
    return JsonResponse(slip.model_dump(mode="json"))
