from rest_framework.response import Response
from rest_framework.views import exception_handler

from integrations.google_sheets import repository as sheets


def handle(error, context):
    statuses = {sheets.DuplicateRecord: 409, sheets.EditConflict: 409,
                sheets.RecordNotFound: 404, sheets.SheetsError: 503}
    if isinstance(error, sheets.SheetsError):
        return Response({"detail": str(error)}, status=statuses.get(type(error), 503))
    return exception_handler(error, context)
