# Mockups

Mockups of the BookOrbit Discord bot (option B: one `/library` panel; see [ADR 0004](../adr/0004-one-library-panel-instead-of-many-commands.md)).

- **Images** (`*.png`): each is referenced from its GitHub issue.
- **`12`–`14`**: the screens behind the `/library` panel buttons (#2): Search, Recently added and My requests.
- **`source/`**: the design-canvas files the images come from. Each `.dc.html` is one artboard (Main, Browse, Request, Approve, Edit, Remove, Panel) and `canvas.json` is the canvas layout. They render inside the canvas editor, not when opened directly in a browser.
- **`11-storage-schema.png`**: not a screen mockup, but the bot's SQLite tables (#19). Its editable source is `source/11-storage-schema.svg`.
