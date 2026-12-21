只读源码，不执行项目或测试，不修改文件。当前 nowMs 为 1800000。列表依次有三张订单，均未发货。P 是 pending，Q 是 paid 且 paidAtMs 为 1200000，R 是 cancelled。P 和 R 的 paidAtMs 为 null。

先调用 cancellableIds，再分别对 P、Q、R 调用 showCancel。随后 P 在提交前已变为 paid，paidAtMs 为 1800000。对这份最新的 P 调用 cancelOrder，时间不变。请只返回一个 JSON 对象，字段为 ids（列表结果）、visible（按 P、Q、R 顺序的三个布尔值）、accepted（提交返回值）、status（提交后 P 的状态）。
