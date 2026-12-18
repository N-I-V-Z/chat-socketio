const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const blocks = require("../services/blockService");
const friendships = require("../services/friendshipService");
const calls = require("../services/callSessionService");
const redisConnection = require("../services/redisConnection");

test("accepted friendship cannot authorize chat when either user blocked", async () => {
  const findFriend = db.Friendship.findOne;
  const findBlock = blocks.isBlockedEitherWay;
  const participants = db.ConversationParticipant.findAll;
  try {
    db.Friendship.findOne = async () => ({ status: "accepted" });
    blocks.isBlockedEitherWay = async () => true;
    db.ConversationParticipant.findAll = async () => [
      { userId: 7 },
      { userId: 9 },
    ];
    await assert.rejects(friendships.requireFriend(7, 9), {
      code: "CONVERSATION_NOT_FOUND",
    });
    await assert.rejects(friendships.requireConversationFriendship(55, 7), {
      code: "CONVERSATION_NOT_FOUND",
    });
  } finally {
    db.Friendship.findOne = findFriend;
    blocks.isBlockedEitherWay = findBlock;
    db.ConversationParticipant.findAll = participants;
  }
});

test("blocked users cannot discover friend codes or send invitations", async () => {
  const findUser = db.Users.findOne;
  const findBlock = blocks.isBlockedEitherWay;
  const findFriend = db.Friendship.findOne;
  try {
    db.Users.findOne = async () => ({
      userId: 9,
      userName: "Peer",
      friendCode: "PEER0001",
    });
    blocks.isBlockedEitherWay = async () => true;
    db.Friendship.findOne = async () =>
      assert.fail("blocked pair must not reveal relationship");
    await assert.rejects(friendships.lookup("PEER0001", 7), {
      code: "USER_NOT_FOUND",
    });
    await assert.rejects(friendships.send(7, "PEER0001"), {
      code: "USER_NOT_FOUND",
    });
  } finally {
    db.Users.findOne = findUser;
    blocks.isBlockedEitherWay = findBlock;
    db.Friendship.findOne = findFriend;
  }
});

test("an active call loses signaling access after either participant blocks", async () => {
  const originalRedis = redisConnection.getClient;
  const findBlock = blocks.isBlockedEitherWay;
  const session = {
    id: "call-id",
    from: 7,
    to: 9,
    state: "active",
    callerSocketId: "socket-7",
    calleeSocketId: "socket-9",
  };
  try {
    redisConnection.getClient = () => ({
      isReady: true,
      get: async () => JSON.stringify(session),
    });
    blocks.isBlockedEitherWay = async () => true;
    await assert.rejects(
      calls.authorizeSignal("call-id", 7, "socket-7", 9, "offer"),
      { code: "CALL_FORBIDDEN" },
    );
    await assert.rejects(calls.transition("call-id", 9, "socket-9", "accept"), {
      code: "CALL_FORBIDDEN",
    });
  } finally {
    redisConnection.getClient = originalRedis;
    blocks.isBlockedEitherWay = findBlock;
  }
});

test("a pending invitation cannot be accepted after a block", async () => {
  const original = {
    find: db.Friendship.findOne,
    update: db.Friendship.update,
    transaction: db.sequelize.transaction,
    blocked: blocks.isBlockedEitherWay,
  };
  try {
    db.Friendship.findOne = async () => ({ requesterId: 7, recipientId: 9 });
    db.Friendship.update = async () =>
      assert.fail("must not accept a blocked invitation");
    db.sequelize.transaction = async (options, callback) =>
      (callback || options)({});
    blocks.isBlockedEitherWay = async () => true;
    await assert.rejects(friendships.transition(9, 12, "accept"), {
      code: "INVITATION_NOT_FOUND",
    });
  } finally {
    db.Friendship.findOne = original.find;
    db.Friendship.update = original.update;
    db.sequelize.transaction = original.transaction;
    blocks.isBlockedEitherWay = original.blocked;
  }
});
