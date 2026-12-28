from decimal import Decimal
from django.conf import settings
from django.db import models

money = dict(max_digits=12, decimal_places=2)

class Business(models.Model):
    name = models.CharField(max_length=120)
    address = models.CharField(max_length=200, blank=True)
    phone = models.CharField(max_length=40, blank=True)
    currency = models.CharField(max_length=8, default="USD")
    secondary_currency = models.CharField(max_length=8, default="ZiG")
    exchange_rate = models.DecimalField(max_digits=12, decimal_places=4, default=Decimal("28.00"))
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    footer = models.CharField(max_length=200, default="Thank you!")
    plan = models.CharField(max_length=20, default="monthly")  # monthly | lifetime
    is_active = models.BooleanField(default=True)
    paid_until = models.DateField(null=True, blank=True)
    grace_days = models.IntegerField(default=3)

class Profile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    business = models.ForeignKey(Business, on_delete=models.CASCADE)
    role = models.CharField(max_length=20, default="staff")
    title = models.CharField(max_length=60, blank=True, default="")
    permissions = models.JSONField(default=dict, blank=True)
    pin = models.CharField(max_length=8, default="1234")

class Product(models.Model):
    business = models.ForeignKey(Business, on_delete=models.CASCADE)
    name = models.CharField(max_length=120)
    category = models.CharField(max_length=60, default="General")
    sku = models.CharField(max_length=40, null=True, blank=True)
    barcode = models.CharField(max_length=64, null=True, blank=True)
    cost = models.DecimalField(**money)
    price = models.DecimalField(**money)
    stock = models.IntegerField(default=0)
    low_stock_threshold = models.IntegerField(default=5)
    class Meta:
        unique_together = [("business", "sku"), ("business", "barcode")]

class StockReceipt(models.Model):
    business = models.ForeignKey(Business, on_delete=models.CASCADE)
    product = models.ForeignKey(Product, on_delete=models.CASCADE)
    received_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    qty = models.PositiveIntegerField()
    unit_cost = models.DecimalField(**money)
    supplier = models.CharField(max_length=120, blank=True)
    note = models.CharField(max_length=200, blank=True)
    received_at = models.DateTimeField(auto_now_add=True)

class Shift(models.Model):
    business = models.ForeignKey(Business, on_delete=models.CASCADE)
    cashier = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    opened_at = models.DateTimeField(auto_now_add=True)
    closed_at = models.DateTimeField(null=True, blank=True)
    opening_float = models.DecimalField(**money, default=0)
    cash_in = models.DecimalField(**money, default=0)
    cash_out = models.DecimalField(**money, default=0)
    counted_cash = models.DecimalField(**money, null=True, blank=True)
    expected_cash = models.DecimalField(**money, null=True, blank=True)
    notes = models.TextField(blank=True, default="")

class Sale(models.Model):
    id = models.UUIDField(primary_key=True)
    business = models.ForeignKey(Business, on_delete=models.CASCADE)
    cashier = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    method = models.CharField(max_length=20)
    discount = models.DecimalField(**money, default=0)
    total = models.DecimalField(**money)
    price_mismatch = models.BooleanField(default=False)
    sold_at = models.DateTimeField()
    synced_at = models.DateTimeField(auto_now_add=True)
    is_refunded = models.BooleanField(default=False)
    refund_reason = models.CharField(max_length=200, blank=True, default="")
    refunded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, related_name="refunds", on_delete=models.SET_NULL)
    refunded_at = models.DateTimeField(null=True, blank=True)

class SaleItem(models.Model):
    sale = models.ForeignKey(Sale, related_name="items", on_delete=models.CASCADE)
    product = models.ForeignKey(Product, on_delete=models.PROTECT)
    qty = models.PositiveIntegerField()
    price = models.DecimalField(**money)
    cost = models.DecimalField(**money)
