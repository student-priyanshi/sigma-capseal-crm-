from django.core.management.base import BaseCommand, CommandError

from integrations.google_sheets.client import get_repository
from integrations.google_sheets.repository import SheetsError


class Command(BaseCommand):
    help = "Create the CRM tabs and headers in Google Sheets"

    def handle(self, *args, **options):
        try:
            for line in get_repository().setup():
                self.stdout.write(line)
        except SheetsError as error:
            raise CommandError(str(error))
