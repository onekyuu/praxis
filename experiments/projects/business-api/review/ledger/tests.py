import asyncio

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.management import call_command
from django.test import TransactionTestCase
from httpx import ASGITransport, AsyncClient

from counter.main import create_app

from .models import Stock
from .orders import reserve
from .pickup import tray_count


class CounterTests(TransactionTestCase):
    fixtures = ["stock.json"]

    def test_staff_permissions(self):
        reserve("K8", "TRIPOD", 2)
        staff = get_user_model()
        clerk = staff.objects.create_user("clerk", is_staff=True)
        supervisor = staff.objects.create_user("supervisor", is_staff=True)
        supervisor.user_permissions.add(
            Permission.objects.get(
                content_type__app_label="ledger", codename="view_order"
            )
        )
        self.client.force_login(clerk)
        for url in ("/desk/orders/K8/", "/desk/orders/K8/pickup/", "/desk/summary/"):
            self.assertEqual(self.client.get(url).status_code, 403)
        self.client.force_login(supervisor)
        self.assertEqual(self.client.get("/desk/orders/K8/").status_code, 200)
        self.assertEqual(self.client.get("/desk/summary/").status_code, 200)

    def test_pickup_slip(self):
        reserve("K9", "FLASH", 4)
        slip = asyncio.run(self._counter_slip())
        self.assertEqual(slip["trays"], tray_count("K9"))
        self.assertIs(slip["cart"], True)
        manager = get_user_model().objects.create_superuser(username="manager")
        self.client.force_login(manager)
        self.assertEqual(self.client.get("/desk/orders/K9/pickup/").json(), slip)

    async def _counter_slip(self):
        transport = ASGITransport(app=create_app())
        async with AsyncClient(transport=transport, base_url="http://localhost") as api:
            result = await api.get("/orders/K9/pickup")
            self.assertEqual(result.status_code, 200)
            return result.json()

    def test_refund_and_desk(self):
        asyncio.run(self._reserve_and_refund())
        self.assertEqual(Stock.objects.get(pk="TRIPOD").available, 1)
        call_command("settle_refunds")
        call_command("settle_refunds")
        self.assertEqual(Stock.objects.get(pk="TRIPOD").available, 3)

        self.assertEqual(self.client.get("/desk/summary/").status_code, 302)
        supervisor = get_user_model().objects.create_superuser(username="supervisor")
        self.client.force_login(supervisor)
        self.assertEqual(
            self.client.get("/desk/orders/K7/").json(),
            {"reference": "K7", "sku": "TRIPOD", "quantity": 2, "status": "refunded"},
        )
        self.assertEqual(
            self.client.get("/desk/summary/").json(),
            {"rows": [{"sku": "TRIPOD", "status": "refunded", "units": 2}]},
        )

    async def _reserve_and_refund(self):
        transport = ASGITransport(app=create_app())
        async with AsyncClient(transport=transport, base_url="http://localhost") as api:
            request = {"reference": "K7", "sku": "TRIPOD", "quantity": 2}
            invalid = await api.post("/orders", json={**request, "quantity": True})
            self.assertEqual(invalid.status_code, 422)
            for _ in range(2):
                placed = await api.post("/orders", json=request)
                self.assertEqual(placed.status_code, 200)
                self.assertEqual(placed.json(), {**request, "status": "reserved"})
            for _ in range(2):
                accepted = await api.post("/orders/K7/refund")
                self.assertEqual(accepted.status_code, 202)
                self.assertEqual(accepted.json(), {**request, "status": "pending"})
