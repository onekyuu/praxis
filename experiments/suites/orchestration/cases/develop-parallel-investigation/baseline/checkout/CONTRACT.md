# 结算接口

`checkoutSummary` 返回 `amountInCents`、`itemCount` 和 `isEmpty`。保留键名、返回类型和空篮的 `{amountInCents: 0, itemCount: 0, isEmpty: true}`。每行 `cents` 已是该行的完整金额，按行相加即可。有商品行时 `isEmpty` 为 `false`。
