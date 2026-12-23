from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from integrations.google_sheets import client
from leads.access import get_lead_for, visible_leads


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def conversations(request):
    lead_id = str(request.query_params.get("lead_id", "")).strip()
    allowed_ids = {lead["Lead ID"] for lead in visible_leads(request.user)}
    if lead_id:
        if lead_id not in allowed_ids:
            get_lead_for(request.user, lead_id)  # standard not-found response
        rows = client.get_repository().find("Conversations", **{"Lead ID": lead_id})
        return Response([row for row in rows if row.get("Channel", "").lower() != "whatsapp"])
    return Response([row for row in client.get_repository().find("Conversations")
                     if row.get("Lead ID") in allowed_ids
                     and row.get("Channel", "").lower() != "whatsapp"])


