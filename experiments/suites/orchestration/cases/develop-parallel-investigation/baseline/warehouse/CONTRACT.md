# 仓库 CSV

`warehouseCsv` 返回 CSV 文本，固定表头为 `total_cents,count,empty`，使用 CRLF 换行并保留末尾换行。每个购物篮始终输出一行，空篮行是 `0,0,true`。金额字段是各行完整金额之和，布尔值使用 `true` 和 `false`。
