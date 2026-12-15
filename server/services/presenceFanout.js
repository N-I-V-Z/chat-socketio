const friendshipService = require("./friendshipService");
const { userRoom } = require("../utils/chatUtils");

async function emitPresence(io, userId, isOnline) {
  const id = Number(userId);
  const friends = await friendshipService.acceptedFriendIds(id);
  const recipients = new Set([id, ...friends]);
  for (const recipientId of recipients) {
    io.to(userRoom(recipientId)).emit("presenceChanged", {
      userId: id,
      isOnline,
    });
  }
}

module.exports = { emitPresence };
