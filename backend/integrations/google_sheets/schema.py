"""Sheet tabs and headers. The first column is always the unique ID."""

def cols(text):
    return [c.strip() for c in text.split(",")]

TABS = {
    # Existing identity fields provide user_id/name/login_email equivalents. New profile fields
    # are appended additively so current user rows and IDs remain untouched.
    "Users": cols("User ID, Firebase UID, Name, Email, Role, Active, Created At, Updated At, "
                  "Contact Email, Contact Number, Gmail Connected, WhatsApp Connected, Gmail OAuth Credentials"),
    # Nonsecret connection metadata only. Provider access tokens and registration PINs stay
    # in the encrypted backend token vault.
    "WhatsAppConnections": cols("Connection ID, Firebase UID, Employee ID, Employee Name, Phone Number, "
                                "Phone Number ID, WABA ID, Business Portfolio ID, Connection Status, "
                                "Connected At, Token Expires At, Last Webhook Activity, Coexistence"),
    "Leads": cols("Lead ID, Company Name, Contact Person, Phone, Email, Location, Machine Model, "
                  "Quotation Amount, Assigned Salesperson, Lead Status, Latest Customer Reply, "
                  "Customer Objection, Expected PO Date, Next Action, Next Follow-up Date, "
                  "Created At, Updated At"),
    "Conversations": cols("Message ID, Lead ID, Channel, Direction, Message, Sent By, "
                          "Provider Message ID, Created At, Salesperson ID, Customer, Customer Email, "
                          "Customer Phone, Status, Updated At, Business Phone Number ID, Provider Timestamp"),
    "Followups": cols("Followup ID, Lead ID, Assigned Salesperson, Channel, Draft, Status, "
                      "Due Date, Approved By, Created At, Updated At"),
    "Activities": cols("Activity ID, Lead ID, User ID, Action, Details, Created At"),
    "Sales": cols("Sale ID, Lead ID, Salesperson, Amount, Closed At, Created At"),
    "AI_Insights": cols("Insight ID, Lead ID, Type, Output JSON, Model, Created At"),
}

ID_PREFIX = {"Users": "USR", "WhatsAppConnections": "WAC", "Leads": "LEAD", "Conversations": "MSG", "Followups": "FUP",
             "Activities": "ACT", "Sales": "SALE", "AI_Insights": "AI"}
