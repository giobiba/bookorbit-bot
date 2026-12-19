# One bot account acts for every member

The bot uses a single BookOrbit user with the `manage_book_requests` and `manage_users` permissions, and files book requests for the linked member through `userId`. We chose this over one API key per member because members would otherwise have to create and hand over keys, and the bot would hold many credentials. The cost is that one key can do a lot, so it stays in the bot's private settings and the safety switches (read-only by default) guard it.
