import os

import django
from fastapi import FastAPI


def create_app() -> FastAPI:
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "desk.settings")
    django.setup()
    # 必须在应用注册后才能导入 ORM 模型。
    from .routes import router

    app = FastAPI()
    app.include_router(router)
    return app
