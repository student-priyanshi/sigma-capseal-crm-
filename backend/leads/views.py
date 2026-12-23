from rest_framework.decorators import api_view
from rest_framework.response import Response

from .access import get_lead_for, visible_leads


@api_view(["GET"])
def leads(request):
    return Response(visible_leads(request.user))


@api_view(["GET"])
def lead_detail(request, lead_id):
    return Response(get_lead_for(request.user, lead_id))
