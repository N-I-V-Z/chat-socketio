# Group chat operations

Group chat uses the existing SQL Server, Redis, Kafka, Socket.IO and file storage configuration. It does not require another database or new environment variables.

## Release

The server startup command runs Sequelize migrations before accepting traffic. The group migration is additive: existing conversations retain the `direct` kind and existing messages remain unchanged. Use the normal deployment and image rollback process if the server does not become healthy after startup.

The initial release creates the group tables and group message routes together. Keep the server and client images from the same release so the `/api/v1/groups` endpoints and group sidebar are available together.

## Access rules

- Group message access is checked against active membership on every history, search, read receipt, attachment ticket and file request.
- A member sees messages with IDs greater than the message cursor recorded when they accept the invitation.
- Leaving or being removed revokes future message and attachment access. Existing short-lived file tickets recheck membership when resolved.
- Invitations can only be sent to accepted friends. The invitee must accept before joining.
- Owners and admins can invite and remove regular members. Only the owner can promote or demote admins and transfer ownership. The owner must transfer ownership before leaving.
- Group calls are not available.

## Smoke test after release

Use three accounts: an owner, an invitee and a nonmember. Create a group from the owner's friend list and accept the invitation from the invitee account. Confirm both members can send, search and read group messages, while the nonmember receives a not-found response. Send a message before a fourth account accepts an invitation, then confirm the new member cannot see the earlier message or its files. Remove or have a member leave and confirm they can no longer open group history or attachment tickets. Check the unread badge and notification history for the remaining members.

The repository test suite uses service and route fakes; it does not provision a second SQL Server. A controlled deployment on the existing non-production environment remains the migration and multi-account acceptance check.
