const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const friendships = require("../services/friendshipService");
const presence = require("../services/presenceService");
const users = require("../services/userService");

test("contact directory includes only the current user's conversation preferences", async () => {
  const originals = {
    list: friendships.list,
    conversations: db.Conversation.findAll,
    preferences: db.ConversationPreference.findAll,
    online: presence.getOnlineUserIds,
  };
  try {
    friendships.list = async () => ({
      friends: [
        { userId: 9, userName: "An" },
        { userId: 11, userName: "Chi" },
      ],
    });
    db.Conversation.findAll = async () => [
      { conversationId: 55, directPairKey: "7:9" },
    ];
    db.ConversationPreference.findAll = async ({ where }) => {
      assert.equal(where.userId, 7);
      return [{ conversationId: 55, muted: true, archived: true }];
    };
    presence.getOnlineUserIds = async () => new Set([9]);
    assert.deepEqual(await users.getAll(7), [
      {
        userId: 9,
        userName: "An",
        avatarFileId: null,
        isOnline: true,
        conversationId: 55,
        muted: true,
        archived: true,
      },
      {
        userId: 11,
        userName: "Chi",
        avatarFileId: null,
        isOnline: false,
        conversationId: null,
        muted: false,
        archived: false,
      },
    ]);
  } finally {
    friendships.list = originals.list;
    db.Conversation.findAll = originals.conversations;
    db.ConversationPreference.findAll = originals.preferences;
    presence.getOnlineUserIds = originals.online;
  }
});
