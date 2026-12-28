from django.contrib import admin
from django.urls import path

from ledger import reports

urlpatterns = [
    path("admin/", admin.site.urls),
    path("desk/orders/<slug:reference>/", reports.order_detail),
    path("desk/orders/<slug:reference>/pickup/", reports.pickup),
    path("desk/summary/", reports.summary),
]
