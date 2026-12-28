from django.db import models


class Stock(models.Model):
    sku = models.CharField(primary_key=True, max_length=12)
    available = models.PositiveIntegerField()


class Status(models.TextChoices):
    RESERVED = "reserved"
    PENDING = "pending"
    REFUNDED = "refunded"


class Order(models.Model):
    reference = models.CharField(primary_key=True, max_length=32)
    stock = models.ForeignKey(Stock, on_delete=models.PROTECT)
    quantity = models.PositiveSmallIntegerField()
    status = models.CharField(max_length=12, choices=Status, default=Status.RESERVED)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(quantity__range=(1, 8)), name="valid_quantity"
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=Status.values), name="valid_status"
            ),
        ]
