from pydantic import BaseModel, Field

from .models import Order, Status


class Receipt(BaseModel):
    reference: str
    sku: str = Field(validation_alias="stock_id")
    quantity: int
    status: Status


def receipt(order: Order) -> Receipt:
    return Receipt.model_validate(order, from_attributes=True)
