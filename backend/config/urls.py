from django.urls import path
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from pos import api

urlpatterns = [
    path("api/token/", TokenObtainPairView.as_view()),
    path("api/token/refresh/", TokenRefreshView.as_view()),
    path("api/register/", api.register_business),
    path("api/bootstrap/", api.bootstrap),
    path("api/settings/", api.business_settings),
    path("api/settings/rate/", api.update_rate),
    path("api/staff/", api.staff_list_create),
    path("api/staff/<int:pk>/", api.staff_delete),
    path("api/sales/", api.create_sale),
    path("api/sales/<uuid:sale_id>/refund/", api.refund_sale),
    path("api/shifts/", api.shifts_api),
    path("api/reports/daily/", api.daily_report),
    path("api/products/", api.create_product),
    path("api/products/import/", api.import_products_csv),
    path("api/products/<int:pk>/", api.product_detail),
    path("api/products/<int:pk>/restock/", api.restock_product),
    path("api/admin/businesses/", api.admin_businesses),
    path("api/admin/businesses/<int:pk>/", api.admin_business_action),
]
