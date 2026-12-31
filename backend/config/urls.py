from django.urls import path
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from leads import views as leads
from users import views as users
from integrations.gmail import views as gmail
from integrations.whatsapp import views as whatsapp
from conversations import views as conversations


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def health(request):
    return Response({"status": "ok", "service": "sigma-crm-api"})


urlpatterns = [
    path("api/health/", health),
    path("api/auth/me/", users.me),
    path("api/profile/", users.profile),
    path("api/integrations/gmail/connect/", gmail.connect),
    path("api/integrations/gmail/callback/", gmail.callback),
    path("api/integrations/gmail/status/", gmail.connection_status),
    path("api/integrations/gmail/send/", gmail.send_email),
    path("api/integrations/gmail/disconnect/", gmail.disconnect),
    path("api/integrations/whatsapp/connect/", whatsapp.connect),
    path("api/integrations/whatsapp/embedded-signup/init/", whatsapp.signup_init),
    path("api/integrations/whatsapp/status/", whatsapp.connection_status),
    path("api/integrations/whatsapp/connections/", whatsapp.connections),
    path("api/integrations/whatsapp/disconnect/", whatsapp.disconnect),
    path("api/integrations/whatsapp/send/", whatsapp.send_message),
    path("api/integrations/whatsapp/session-log/", whatsapp.signup_session_log),
    path("api/integrations/whatsapp/webhook/", whatsapp.webhook),
    path("api/conversations/", conversations.conversations),
    path("api/users/", users.users),
    path("api/users/<str:user_id>/", users.user_detail),
    path("api/leads/", leads.leads),
    path("api/leads/<str:lead_id>/", leads.lead_detail),
]
