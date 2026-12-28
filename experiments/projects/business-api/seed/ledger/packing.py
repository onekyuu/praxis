"""库房备货机的搬运标准。"""

CART_MIN_UNITS = 4
TRIPOD_CART_MIN_UNITS = 2


def needs_cart(sku: str, quantity: int) -> bool:
    minimum = TRIPOD_CART_MIN_UNITS if sku == "TRIPOD" else CART_MIN_UNITS
    return quantity >= minimum
