"""Every lead or conversation request must go through these functions."""
from rest_framework.exceptions import NotFound

from integrations.google_sheets import client


def visible_leads(user):
    repo = client.get_repository()
    if user.is_admin:
        return repo.find("Leads")
    return repo.find("Leads", **{"Assigned Salesperson": user.id})


def get_lead_for(user, lead_id):
    for lead in visible_leads(user):
        if lead["Lead ID"] == lead_id:
            return lead
    # Same answer for "missing" and "not yours", so IDs cannot be guessed.
    raise NotFound("Lead not found.")
