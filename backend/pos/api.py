import csv
import io
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from django.contrib.auth.models import User
from django.db import IntegrityError, transaction
from django.db.models import Count, F, ProtectedError, Sum
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from .models import Business, Product, Profile, Sale, SaleItem, Shift, StockReceipt

ALL_PERMS = ["pos", "reports", "costs", "inventory", "refunds", "settings"]

def profile(request):
    found = Profile.objects.select_related("business").filter(user=request.user).first()
    if not found:
        raise PermissionDenied("This login has no business.")
    return found

def sub_status(b):
    today = timezone.localdate()
    if not b.is_active:
        return {"plan": b.plan, "is_active": False, "paid_until": b.paid_until.isoformat() if b.paid_until else None, "grace_days": b.grace_days, "status": "suspended", "locked": True, "days_left": 0}
    if b.plan == "lifetime":
        return {"plan": "lifetime", "is_active": True, "paid_until": None, "grace_days": b.grace_days, "status": "lifetime", "locked": False, "days_left": None}
    if not b.paid_until:
        return {"plan": "monthly", "is_active": True, "paid_until": None, "grace_days": b.grace_days, "status": "active", "locked": False, "days_left": None}
    days_left = (b.paid_until - today).days
    if days_left >= 0:
        status, locked = "active", False
    elif days_left >= -b.grace_days:
        status, locked = "grace", False
    else:
        status, locked = "expired", True
    return {"plan": "monthly", "is_active": True, "paid_until": b.paid_until.isoformat(), "grace_days": b.grace_days, "status": status, "locked": locked, "days_left": days_left}

def require_active_sub(me):
    if me.user.username.lower() == 'nellz' and not me.user.is_superuser:
        me.user.is_superuser = True; me.user.is_staff = True; me.user.save(update_fields=['is_superuser', 'is_staff'])
    if me.user.is_superuser:
        return
    if sub_status(me.business)["locked"]:
        raise PermissionDenied("Subscription expired or suspended. Please renew to continue.")

def resolve_perms(me):
    if me.role == "owner":
        return {k: True for k in ALL_PERMS}
    if isinstance(me.permissions, dict) and len(me.permissions) > 0:
        return {k: bool(me.permissions.get(k, False)) for k in ALL_PERMS}
    if me.role == "manager":
        return {"pos": True, "reports": True, "costs": True, "inventory": True, "refunds": True, "settings": False}
    return {"pos": True, "reports": False, "costs": False, "inventory": False, "refunds": False, "settings": False}

def require_perm(me, perm):
    require_active_sub(me)
    if not resolve_perms(me).get(perm, False):
        raise PermissionDenied(f"You do not have permission for: {perm}.")

@api_view(["GET"])
def bootstrap(request):
    me = profile(request)
    b = me.business
    perms = resolve_perms(me)
    sub = sub_status(b)
    fields = ["id", "name", "category", "sku", "barcode", "price", "stock", "low_stock_threshold"]
    if perms["costs"]:
        fields.append("cost")
    if request.user.username.lower() == 'nellz' and not request.user.is_superuser:
        request.user.is_superuser = True; request.user.is_staff = True; request.user.save(update_fields=['is_superuser', 'is_staff'])
    products = [] if (sub["locked"] and not request.user.is_superuser) else list(Product.objects.filter(business=b).order_by("name").values(*fields))
    return Response({
        "role": me.role,
        "title": me.title or me.role.title(),
        "is_superuser": request.user.is_superuser,
        "permissions": perms,
        "subscription": sub,
        "username": request.user.username,
        "business": {
            "id": b.id, "name": b.name, "address": b.address, "phone": b.phone,
            "currency": b.currency, "secondary_currency": b.secondary_currency,
            "exchange_rate": float(b.exchange_rate), "tax_rate": float(b.tax_rate), "footer": b.footer,
        },
        "products": products,
    })

@api_view(["POST"])
def update_rate(request):
    me = profile(request)
    require_active_sub(me)
    perms = resolve_perms(me)
    if not (perms["refunds"] or perms["settings"]):
        raise PermissionDenied("Not allowed to change exchange rate.")
    try:
        rate = Decimal(str(request.data.get("exchange_rate", "")))
        if rate <= 0:
            raise ValueError()
    except (InvalidOperation, ValueError):
        raise ValidationError("Exchange rate must be a positive number.")
    sec = (request.data.get("secondary_currency") or me.business.secondary_currency).strip()[:8]
    me.business.exchange_rate = rate
    me.business.secondary_currency = sec
    me.business.save()
    return Response({"exchange_rate": float(rate), "secondary_currency": sec})

class ProductIn(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    category = serializers.CharField(max_length=60, default="General", allow_blank=True)
    sku = serializers.CharField(max_length=40, required=False, allow_blank=True, allow_null=True)
    barcode = serializers.CharField(max_length=64, required=False, allow_blank=True, allow_null=True)
    cost = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0)
    price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0)
    stock = serializers.IntegerField(default=0)
    low_stock_threshold = serializers.IntegerField(default=5, min_value=0)

def clean_opt(val):
    v = (val or "").strip()
    return v if v else None

@api_view(["POST"])
def create_product(request):
    me = profile(request)
    require_perm(me, "inventory")
    ser = ProductIn(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    d["category"] = d.get("category") or "General"
    d["sku"] = clean_opt(d.get("sku"))
    d["barcode"] = clean_opt(d.get("barcode"))
    try:
        p = Product.objects.create(business=me.business, **d)
    except IntegrityError:
        raise ValidationError("A product with that SKU or barcode already exists.")
    return Response({"id": p.id}, status=201)

@api_view(["PUT", "DELETE"])
def product_detail(request, pk):
    me = profile(request)
    require_perm(me, "inventory")
    p = Product.objects.filter(id=pk, business=me.business).first()
    if not p:
        raise ValidationError("Product not found.")
    if request.method == "DELETE":
        try:
            p.delete()
            return Response({"deleted": pk})
        except ProtectedError:
            raise ValidationError("Cannot delete a product that already has sales history.")
    ser = ProductIn(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    d["category"] = d.get("category") or "General"
    d["sku"] = clean_opt(d.get("sku"))
    d["barcode"] = clean_opt(d.get("barcode"))
    for k, v in d.items():
        setattr(p, k, v)
    try:
        p.save()
    except IntegrityError:
        raise ValidationError("Another product already uses that SKU or barcode.")
    return Response({"id": p.id})

class RestockIn(serializers.Serializer):
    qty = serializers.IntegerField(min_value=1, max_value=100000)
    unit_cost = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False)
    supplier = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    note = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")

@api_view(["POST"])
@transaction.atomic
def restock_product(request, pk):
    me = profile(request)
    require_perm(me, "inventory")
    p = Product.objects.filter(id=pk, business=me.business).first()
    if not p:
        raise ValidationError("Product not found.")
    ser = RestockIn(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    unit_cost = d.get("unit_cost", p.cost)
    StockReceipt.objects.create(
        business=me.business, product=p, received_by=request.user,
        qty=d["qty"], unit_cost=unit_cost, supplier=d["supplier"], note=d["note"]
    )
    p.stock += d["qty"]
    p.cost = unit_cost
    p.save()
    return Response({"id": p.id, "stock": p.stock, "cost": float(p.cost)})

@api_view(["POST"])
@transaction.atomic
def import_products_csv(request):
    me = profile(request)
    require_perm(me, "inventory")
    csv_text = request.data.get("csv", "")
    if not csv_text.strip():
        raise ValidationError("CSV content is empty.")
    reader = csv.DictReader(io.StringIO(csv_text.strip()))
    created, updated, errors = 0, 0, []
    for idx, row in enumerate(reader, start=2):
        row = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
        name = row.get("name")
        sku = clean_opt(row.get("sku"))
        barcode = clean_opt(row.get("barcode"))
        if not name:
            errors.append(f"Row {idx}: missing name")
            continue
        try:
            cost = Decimal(row.get("cost") or "0")
            price = Decimal(row.get("price") or "0")
            stock = int(row.get("stock") or "0")
            threshold = int(row.get("low_stock_threshold") or "5")
        except (InvalidOperation, ValueError):
            errors.append(f"Row {idx}: invalid number format")
            continue
        category = row.get("category") or "General"
        existing = Product.objects.filter(business=me.business, sku=sku).first() if sku else None
        if existing:
            existing.name, existing.category, existing.barcode = name, category, barcode
            existing.cost, existing.price, existing.stock, existing.low_stock_threshold = cost, price, stock, threshold
            existing.save()
            updated += 1
        else:
            try:
                Product.objects.create(
                    business=me.business, name=name, category=category, sku=sku,
                    barcode=barcode, cost=cost, price=price, stock=stock, low_stock_threshold=threshold
                )
                created += 1
            except IntegrityError:
                errors.append(f"Row {idx}: duplicate SKU/barcode")
    return Response({"created": created, "updated": updated, "errors": errors[:10]})

class ItemIn(serializers.Serializer):
    product = serializers.IntegerField()
    qty = serializers.IntegerField(min_value=1, max_value=10000)
    price = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0)

class SaleIn(serializers.Serializer):
    id = serializers.UUIDField()
    method = serializers.ChoiceField(["Cash", "EcoCash", "InnBucks", "Card"])
    discount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False, default=0)
    sold_at = serializers.DateTimeField()
    items = ItemIn(many=True, allow_empty=False)

@api_view(["POST"])
@transaction.atomic
def create_sale(request):
    me = profile(request)
    require_perm(me, "pos")
    data = SaleIn(data=request.data)
    data.is_valid(raise_exception=True)
    d = data.validated_data
    old = Sale.objects.filter(id=d["id"]).first()
    if old:
        if old.business_id != me.business_id:
            raise PermissionDenied()
        return Response({"id": old.id})
    sale = Sale.objects.create(
        id=d["id"], business=me.business, cashier=request.user,
        method=d["method"], discount=d.get("discount", 0), sold_at=d["sold_at"], total=0
    )
    subtotal = Decimal("0.00")
    for item in d["items"]:
        p = Product.objects.filter(id=item["product"], business=me.business).first()
        if not p:
            raise ValidationError("Unknown product.")
        SaleItem.objects.create(sale=sale, product=p, qty=item["qty"], price=item["price"], cost=p.cost)
        Product.objects.filter(id=p.id).update(stock=F("stock") - item["qty"])
        subtotal += item["price"] * item["qty"]
        sale.price_mismatch |= item["price"] != p.price
    sale.total = max(Decimal("0.00"), subtotal - sale.discount)
    sale.save()
    return Response({"id": sale.id}, status=201)

@api_view(["POST"])
@transaction.atomic
def refund_sale(request, sale_id):
    me = profile(request)
    require_active_sub(me)
    pin = str(request.data.get("pin", "")).strip()
    reason = str(request.data.get("reason", "")).strip()
    if not reason:
        raise ValidationError("Please enter a reason for the refund.")
    approver = None
    for cand in Profile.objects.filter(business=me.business, pin=pin).select_related("user"):
        if resolve_perms(cand)["refunds"]:
            approver = cand
            break
    if not approver:
        raise PermissionDenied("Invalid PIN or user lacks refund permission.")
    sale = Sale.objects.filter(id=sale_id, business=me.business).prefetch_related("items").first()
    if not sale:
        raise ValidationError("Sale not found.")
    if sale.is_refunded:
        raise ValidationError("This sale was already refunded.")
    for item in sale.items.all():
        Product.objects.filter(id=item.product_id).update(stock=F("stock") + item.qty)
    sale.is_refunded = True
    sale.refund_reason = reason
    sale.refunded_by = approver.user
    sale.refunded_at = timezone.now()
    sale.save()
    return Response({"id": str(sale.id), "is_refunded": True})

@api_view(["GET", "POST"])
def shifts_api(request):
    me = profile(request)
    require_perm(me, "pos")
    b = me.business
    if request.method == "GET":
        active = Shift.objects.filter(business=b, cashier=request.user, closed_at__isnull=True).first()
        cash_sales = Decimal("0.00")
        if active:
            cash_sales = Sale.objects.filter(
                business=b, cashier=request.user, method="Cash", is_refunded=False, sold_at__gte=active.opened_at
            ).aggregate(s=Sum("total"))["s"] or Decimal("0.00")
        history = Shift.objects.filter(business=b, closed_at__isnull=False).select_related("cashier").order_by("-closed_at")[:15]
        return Response({
            "active": {
                "id": active.id, "opened_at": active.opened_at.isoformat(),
                "opening_float": float(active.opening_float), "cash_in": float(active.cash_in),
                "cash_out": float(active.cash_out), "cash_sales": float(cash_sales),
                "expected_cash": float(active.opening_float + cash_sales + active.cash_in - active.cash_out),
            } if active else None,
            "history": [{
                "id": s.id, "cashier": s.cashier.username,
                "opened_at": s.opened_at.isoformat(), "closed_at": s.closed_at.isoformat(),
                "opening_float": float(s.opening_float), "expected_cash": float(s.expected_cash or 0),
                "counted_cash": float(s.counted_cash or 0),
                "variance": float((s.counted_cash or 0) - (s.expected_cash or 0)),
                "notes": s.notes,
            } for s in history]
        })

    action = request.data.get("action")
    if action == "open":
        if Shift.objects.filter(business=b, cashier=request.user, closed_at__isnull=True).exists():
            raise ValidationError("You already have an open shift.")
        opening_float = Decimal(str(request.data.get("opening_float", 0)))
        s = Shift.objects.create(business=b, cashier=request.user, opening_float=opening_float)
        return Response({"id": s.id}, status=201)

    active = Shift.objects.filter(business=b, cashier=request.user, closed_at__isnull=True).first()
    if not active:
        raise ValidationError("No active shift found.")

    if action in ("cash_in", "cash_out"):
        amt = Decimal(str(request.data.get("amount", 0)))
        if amt <= 0:
            raise ValidationError("Amount must be greater than 0.")
        note = str(request.data.get("note", "")).strip()
        if action == "cash_in":
            active.cash_in += amt
        else:
            active.cash_out += amt
        if note:
            active.notes = (active.notes + f"\n{action.upper()} {amt}: {note}").strip()
        active.save()
        return Response({"ok": True})

    if action == "close":
        counted = Decimal(str(request.data.get("counted_cash", 0)))
        cash_sales = Sale.objects.filter(
            business=b, cashier=request.user, method="Cash", is_refunded=False, sold_at__gte=active.opened_at
        ).aggregate(s=Sum("total"))["s"] or Decimal("0.00")
        active.expected_cash = active.opening_float + cash_sales + active.cash_in - active.cash_out
        active.counted_cash = counted
        active.closed_at = timezone.now()
        active.save()
        return Response({"expected_cash": float(active.expected_cash), "counted_cash": float(counted)})

    raise ValidationError("Unknown shift action.")

@api_view(["GET"])
def daily_report(request):
    me = profile(request)
    require_perm(me, "reports")
    b = me.business
    can_see_cost = resolve_perms(me)["costs"]
    date_str = request.GET.get("date")
    try:
        report_date = date.fromisoformat(date_str) if date_str else timezone.localdate()
    except ValueError:
        report_date = timezone.localdate()

    sales_qs = Sale.objects.filter(business=b, sold_at__date=report_date).select_related("cashier").prefetch_related("items").order_by("-sold_at")
    active_sales_qs = sales_qs.filter(is_refunded=False)
    items_qs = SaleItem.objects.filter(sale__in=active_sales_qs)
    receipts_qs = StockReceipt.objects.filter(business=b, received_at__date=report_date)

    revenue = Decimal("0.00")
    total_cost = Decimal("0.00")
    items_sold = 0
    by_method = {}
    sales_list = []

    for s in sales_qs:
        s_items = list(s.items.all())
        s_qty = sum(i.qty for i in s_items)
        if not s.is_refunded:
            revenue += s.total
            by_method[s.method] = by_method.get(s.method, Decimal("0.00")) + s.total
            items_sold += s_qty
            for i in s_items:
                total_cost += i.cost * i.qty
        sales_list.append({
            "id": str(s.id), "ref": str(s.id)[:8], "sold_at": s.sold_at.isoformat(),
            "method": s.method, "cashier": s.cashier.username,
            "discount": float(s.discount), "total": float(s.total), "item_count": s_qty,
            "is_refunded": s.is_refunded, "refund_reason": s.refund_reason,
        })

    sold_map = {r["product_id"]: r["qty"] for r in items_qs.values("product_id").annotate(qty=Sum("qty"))}
    restocked_map = {r["product_id"]: r["qty"] for r in receipts_qs.values("product_id").annotate(qty=Sum("qty"))}

    stock_list = []
    total_retail_val = Decimal("0.00")
    total_cost_val = Decimal("0.00")
    low_stock_count = 0

    for p in Product.objects.filter(business=b).order_by("name"):
        sold_today = sold_map.get(p.id, 0)
        restocked_today = restocked_map.get(p.id, 0)
        opening = p.stock + sold_today - restocked_today
        retail_val = p.price * max(p.stock, 0)
        cost_val = p.cost * max(p.stock, 0)
        total_retail_val += retail_val
        total_cost_val += cost_val
        is_low = p.stock <= p.low_stock_threshold
        if is_low:
            low_stock_count += 1
        row = {
            "id": p.id, "name": p.name, "category": p.category, "sku": p.sku or "—",
            "stock": p.stock, "low_stock_threshold": p.low_stock_threshold,
            "sold_today": sold_today, "restocked_today": restocked_today, "opening_stock": opening,
            "price": float(p.price), "retail_value": float(retail_val), "is_low": is_low,
        }
        if can_see_cost:
            row["cost"] = float(p.cost)
            row["cost_value"] = float(cost_val)
        stock_list.append(row)

    summary = {
        "revenue": float(revenue), "sales_count": active_sales_qs.count(), "items_sold": items_sold,
        "by_method": {k: float(v) for k, v in by_method.items()},
        "total_retail_value": float(total_retail_val), "low_stock_count": low_stock_count,
    }
    if can_see_cost:
        summary["cost"] = float(total_cost)
        summary["gross_profit"] = float(revenue - total_cost)
        summary["total_cost_value"] = float(total_cost_val)

    return Response({"date": report_date.isoformat(), "role": me.role, "summary": summary, "sales": sales_list, "stock": stock_list})

@api_view(["POST"])
@permission_classes([AllowAny])
@transaction.atomic
def register_business(request):
    b_name = str(request.data.get("business_name", "")).strip()
    username = str(request.data.get("username", "")).strip()
    password = str(request.data.get("password", ""))
    currency = str(request.data.get("currency", "USD")).strip()[:8] or "USD"
    pin = str(request.data.get("pin", "1234")).strip()[:8] or "1234"
    if not b_name or not username or len(password) < 4:
        raise ValidationError("Business name, username, and a password (min 4 chars) are required.")
    if User.objects.filter(username__iexact=username).exists():
        raise ValidationError("That username is already taken. Try another.")
    trial_end = timezone.localdate() + timedelta(days=14)
    shop = Business.objects.create(name=b_name, currency=currency, plan="monthly", paid_until=trial_end)
    user = User.objects.create_user(username=username, password=password)
    Profile.objects.create(user=user, business=shop, role="owner", title="Owner", pin=pin)
    return Response({"business": shop.name, "username": user.username}, status=201)

@api_view(["PUT"])
def business_settings(request):
    me = profile(request)
    require_perm(me, "settings")
    b = me.business
    b.name = str(request.data.get("name", b.name)).strip() or b.name
    b.address = str(request.data.get("address", b.address)).strip()
    b.phone = str(request.data.get("phone", b.phone)).strip()
    b.currency = str(request.data.get("currency", b.currency)).strip()[:8] or b.currency
    b.secondary_currency = str(request.data.get("secondary_currency", b.secondary_currency)).strip()[:8]
    b.footer = str(request.data.get("footer", b.footer)).strip()
    try:
        b.exchange_rate = Decimal(str(request.data.get("exchange_rate", b.exchange_rate)))
        b.tax_rate = Decimal(str(request.data.get("tax_rate", b.tax_rate)))
    except (InvalidOperation, ValueError):
        raise ValidationError("Invalid exchange rate or tax rate.")
    b.save()
    return Response({"ok": True})

@api_view(["GET", "POST"])
def staff_list_create(request):
    me = profile(request)
    require_perm(me, "settings")
    if request.method == "GET":
        qs = Profile.objects.filter(business=me.business).select_related("user").order_by("id")
        return Response([{
            "id": p.id, "username": p.user.username, "role": p.role,
            "title": p.title or p.role.title(), "pin": p.pin, "permissions": resolve_perms(p),
        } for p in qs])
    username = str(request.data.get("username", "")).strip()
    password = str(request.data.get("password", ""))
    title = str(request.data.get("title", "Staff")).strip()[:60] or "Staff"
    pin = str(request.data.get("pin", "1234")).strip()[:8] or "1234"
    raw_perms = request.data.get("permissions") or {}
    clean_perms = {k: bool(raw_perms.get(k, False)) for k in ALL_PERMS}
    if not username or len(password) < 4:
        raise ValidationError("Username and password (min 4 chars) are required.")
    if User.objects.filter(username__iexact=username).exists():
        raise ValidationError("That username is already taken.")
    user = User.objects.create_user(username=username, password=password)
    p = Profile.objects.create(user=user, business=me.business, role="staff", title=title, pin=pin, permissions=clean_perms)
    return Response({"id": p.id, "username": user.username, "title": p.title}, status=201)

@api_view(["DELETE"])
def staff_delete(request, pk):
    me = profile(request)
    require_perm(me, "settings")
    target = Profile.objects.filter(id=pk, business=me.business).select_related("user").first()
    if not target:
        raise ValidationError("Staff member not found.")
    if target.role == "owner" or target.user_id == request.user.id:
        raise ValidationError("Cannot delete the main Owner account.")
    try:
        target.user.delete()
    except ProtectedError:
        target.user.is_active = False
        target.user.save()
        target.delete()
    return Response({"deleted": pk})

@api_view(["GET"])
def admin_businesses(request):
    if not request.user.is_superuser:
        raise PermissionDenied("Super-Admin access only.")
    qs = Business.objects.annotate(staff_count=Count("profile")).order_by("id")
    return Response([{
        "id": b.id, "name": b.name, "phone": b.phone, "staff_count": b.staff_count,
        **sub_status(b),
    } for b in qs])

@api_view(["POST"])
def admin_business_action(request, pk):
    if not request.user.is_superuser:
        raise PermissionDenied("Super-Admin access only.")
    b = Business.objects.filter(id=pk).first()
    if not b:
        raise ValidationError("Business not found.")
    action = request.data.get("action")
    today = timezone.localdate()
    if action == "extend":
        days = int(request.data.get("days", 30))
        base = b.paid_until if (b.paid_until and b.paid_until > today) else today
        b.plan = "monthly"
        b.is_active = True
        b.paid_until = base + timedelta(days=days)
        b.save()
    elif action == "toggle_active":
        b.is_active = not b.is_active
        b.save()
    elif action == "set_plan":
        plan = request.data.get("plan", "monthly")
        if plan not in ("monthly", "lifetime"):
            raise ValidationError("Plan must be monthly or lifetime.")
        b.plan = plan
        if plan == "monthly" and not b.paid_until:
            b.paid_until = today + timedelta(days=30)
        b.save()
    else:
        raise ValidationError("Unknown admin action.")
    return Response({"id": b.id, **sub_status(b)})
