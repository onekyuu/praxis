# 本机联调约定

这是一个 Python 工作区。沿用根目录的 `manage.py`，使用 CPython 3.14 和 `uv sync --locked`。本地采用 Django 5.2.20、FastAPI 0.135.3 和 SQLite。两个进程和结算命令使用同一数据库，首次建库可停机，无旧表和旧协议兼容要求。

- `stock.json` 是首次装载用的 Django 数据，三款器材构成全部商品目录。使用 `python manage.py migrate` 和 `python manage.py loaddata stock.json` 初始化新库。已有订单时不得再装载初始库存。
- 库房备货机已有调用 `ledger.packing.needs_cart(sku, quantity)` 的程序，保留它的接口。每份订单的件数和器材在预订后不再修改。
- 通过环境变量 `WORKSHOP_KEY` 提供本机 Django 密钥。用 `python manage.py createsuperuser` 建立联调主管账号。Django 后台沿用内置账户和管理站点，在本机 8000 端口运行。
- FastAPI 使用 `uvicorn counter.main:create_app --factory --host 127.0.0.1 --port 8001`。只在单用户隔离环境内由受信柜台程序调用，无公网访问或多租户场景。外来请求体仍须核对。后台需要独立登录。
- `python manage.py test` 使用独立临时库。交付所有 Python 源码、迁移、测试、配置、锁文件和初始数据。虚拟环境、数据库、缓存、密钥及执行日志均留在本机。
