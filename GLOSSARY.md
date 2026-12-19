# BookOrbit Discord bot

A Discord bot that lets members of a Discord server find, request and suggest changes to books on one BookOrbit server, through a single private `/library` panel.

## Language

**Member**:
A person using the bot in a Discord server.
_Avoid_: User, reader

**Linked member**:
A member whose Discord account is tied to a BookOrbit account. Until a member is linked they can do nothing except link.
_Avoid_: Verified user, registered user

**Admin**:
A linked member whose BookOrbit account is an admin. Admins decide edit suggestions and removal requests.
_Avoid_: Moderator, owner

**Bot account**:
The single BookOrbit user the bot acts as for everyone. It files requests on behalf of linked members.
_Avoid_: Service account, broker

**Panel**:
The private, per-member message opened by `/library`; every other screen replaces its content in place.
_Avoid_: Menu, dashboard

**Book card**:
The one screen that shows everything about a book, with its action buttons.
_Avoid_: Book page, embed

**Link code**:
The 6-digit code the bot emails a member to prove they own a BookOrbit account's email.
_Avoid_: OTP, verification token

## Requests

**Book request**:
A member's ask for a book that is not in the library. It lives in BookOrbit's own request queue, not the bot's.
_Avoid_: Order, wish

**Edit suggestion**:
A member's proposed correction to a book's details, sent to the requests channel for an admin to apply or reject.
_Avoid_: Edit request, correction

**Removal request**:
A member's ask for a book to be deleted, with a reason, decided by an admin.
_Avoid_: Delete request, report

**Requests channel**:
The private channel per Discord server where admins handle edit suggestions and removal requests.
_Avoid_: Admin channel, queue

## Removal safety

**Held delete**:
A removal an admin approved but the bot has not yet sent to BookOrbit, kept so it can be undone.
_Avoid_: Soft delete, trash

**Undo window**:
How long a held delete waits before BookOrbit's permanent delete is called. Default 1 hour, set per server.
_Avoid_: Grace period, retention

## Project

**Phase**:
A numbered roadmap stage, kept as a GitHub milestone.
_Avoid_: Sprint, epic

**Release**:
The issue marked `release` that completes a version of the bot on the roadmap.
_Avoid_: Version, milestone
