# Members link their account with an emailed code

A member proves they own a BookOrbit account by entering a 6-digit link code the bot emails to that account's email (10-minute expiry, limited attempts). We considered admins linking everyone by hand and OAuth; neither exists in BookOrbit for bots, and hand-linking does not scale. It depends on the bot's SMTP setup, so without SMTP an admin must link members manually.
