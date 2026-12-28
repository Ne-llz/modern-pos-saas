from decimal import Decimal
import uuid
from django.conf import settings
from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone
from pos.models import Business, Product, Profile, Sale, SaleItem

ITEMS = """Bread:1.00 Milk 1L:1.60 Sugar 2kg:2.50 Cooking Oil 2L:4.20 Mealie Meal 10kg:7.50 Rice 2kg:3.00
Flour 2kg:2.40 Salt 1kg:0.60 Eggs 30:5.50 Tea Bags:1.80 Coffee 100g:3.50 Cola 2L:2.00 Water 500ml:0.50
Orange Crush 2L:2.80 Bath Soap:0.90 Washing Powder 1kg:2.70 Toothpaste:1.50 Candles 6:1.20 Matches 10:0.70 Biscuits:1.10"""

class Command(BaseCommand):
    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Demo logins are for local development only.")
        if User.objects.filter(username="owner").exists():
            return self.stdout.write("Demo data already exists.")
        shop = Business.objects.create(name="Demo Mini Market", address="1 Sample Road", phone="000 000", tax_rate=15)
        users = {}
        for role in ["owner", "manager", "cashier"]:
            users[role] = User.objects.create_user(role, password="demo1234")
            Profile.objects.create(user=users[role], business=shop, role=role)
        entries = [e.rsplit(":", 1) for line in ITEMS.split("\n") for e in __import__("re").findall(r"\S.*?:\d+\.\d\d", line)]
        products = [Product.objects.create(business=shop, name=n, sku=f"SKU{i:03}", barcode=f"600100000{i:04}",
                    price=Decimal(p), cost=(Decimal(p) * Decimal("0.75")).quantize(Decimal("0.01")), stock=50)
                    for i, (n, p) in enumerate(entries, 1)]
        for p in products[:5]:
            s = Sale.objects.create(id=uuid.uuid4(), business=shop, cashier=users["cashier"], method="Cash", total=p.price, sold_at=timezone.now())
            SaleItem.objects.create(sale=s, product=p, qty=1, price=p.price, cost=p.cost)
            p.stock -= 1
            p.save()
        self.stdout.write(f"Seeded {len(products)} products.")
