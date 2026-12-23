from django.core.management.base import BaseCommand, CommandError

from integrations.google_sheets.client import get_repository
from integrations.google_sheets.repository import SheetsError


class Command(BaseCommand):
    help = "Write one test row to Activities and read it back"

    def handle(self, *args, **options):
        try:
            repo = get_repository()
            row = repo.insert("Activities", {"Action": "TEST", "Details": "=1+1 should stay as text"})
            found = repo.find("Activities", **{"Activity ID": row["Activity ID"]})
        except SheetsError as error:
            raise CommandError(str(error))
        if not found:
            raise CommandError("Row was written but could not be read back")
        self.stdout.write(f"SUCCESS: {row['Activity ID']} saved and read back")
