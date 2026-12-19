# Removals are held for an undo window

BookOrbit's delete is permanent and removes files, and it has no trash. So when an admin approves a removal request the bot keeps the delete as a held delete for the server's undo window (default 1 hour) and calls BookOrbit only when the window ends. Held deletes are stored in SQLite so a restart does not lose them. The cost is that a removal is not immediate.
