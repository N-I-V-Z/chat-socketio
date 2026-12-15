const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const friendships = require("../services/friendshipService");
const notifications = require("../services/notificationService");

test("friend codes normalize consistently and reject invalid input", () => {
  assert.equal(friendships.normalizeCode("  a1b2-c3d4  "), "A1B2-C3D4");
  assert.throws(() => friendships.normalizeCode("a b"), {
    code: "INVALID_FRIEND_CODE",
  });
  assert.throws(() => friendships.normalizeCode(""), {
    code: "INVALID_FRIEND_CODE",
  });
});

test("conversation access requires an accepted friendship, including old conversations", async () => {
  const original = db.Friendship?.findOne;
  const participants = db.ConversationParticipant.findAll;
  try {
    db.ConversationParticipant.findAll = async () => [
      { userId: 7 },
      { userId: 9 },
    ];
    db.Friendship.findOne = async () => null;
    await assert.rejects(friendships.requireConversationFriendship(44, 7), {
      code: "CONVERSATION_NOT_FOUND",
    });
    db.Friendship.findOne = async () => ({ status: "accepted" });
    await friendships.requireConversationFriendship(44, 7);
  } finally {
    db.ConversationParticipant.findAll = participants;
    if (db.Friendship) db.Friendship.findOne = original;
  }
});

test("a pending invitation can only be accepted by its recipient", async () => {
  const update = db.Friendship.update;
  const findOne = db.Friendship.findOne;
  const transaction = db.sequelize.transaction;
  const recordFriend = notifications.recordFriend;
  try {
    db.sequelize.transaction = async (callback) =>
      callback({ id: "test-transaction" });
    notifications.recordFriend = async (type, userId, actorId, subjectId) => {
      assert.deepEqual(
        [type, userId, actorId, subjectId],
        ["friend_accepted", 7, 9, 12],
      );
    };
    db.Friendship.update = async (values, { where }) => {
      assert.equal(where.recipientId, 9);
      assert.equal(where.status, "pending");
      assert.equal(values.status, "accepted");
      assert.ok(values.acceptedAt instanceof Date);
      return [where.recipientId === 9 ? 1 : 0];
    };
    db.Friendship.findOne = async () => ({ requesterId: 7, recipientId: 9 });
    assert.deepEqual(await friendships.transition(9, 12, "accept"), {
      invitationId: 12,
      status: "accepted",
      otherUserId: 7,
    });
  } finally {
    db.Friendship.update = update;
    db.Friendship.findOne = findOne;
    db.sequelize.transaction = transaction;
    notifications.recordFriend = recordFriend;
  }
});

test("sending an invitation is blocked when the pair already exists", async () => {
  const findUser = db.Users.findOne;
  const findFriendship = db.Friendship.findOne;
  const createFriendship = db.Friendship.create;
  try {
    db.Users.findOne = async () => ({ userId: 9 });
    db.Friendship.findOne = async () => ({ status: "pending", recipientId: 7 });
    db.Friendship.create = async () =>
      assert.fail("must not create duplicate invitation");
    await assert.rejects(friendships.send(7, "AN1234"), {
      code: "INVITATION_RECEIVED",
    });
  } finally {
    db.Users.findOne = findUser;
    db.Friendship.findOne = findFriendship;
    db.Friendship.create = createFriendship;
  }
});

test("only the requester can cancel a pending invitation", async () => {
  const findOne = db.Friendship.findOne;
  const destroy = db.Friendship.destroy;
  try {
    db.Friendship.findOne = async ({ where }) => {
      assert.equal(where.requesterId, 7);
      return null;
    };
    db.Friendship.destroy = async () =>
      assert.fail("must not delete an unauthorized invitation");
    await assert.rejects(friendships.transition(7, 12, "cancel"), {
      code: "INVITATION_NOT_FOUND",
    });
  } finally {
    db.Friendship.findOne = findOne;
    db.Friendship.destroy = destroy;
  }
});

test("duplicate friend codes return a conflict", async () => {
  const update = db.Users.update;
  try {
    db.Users.update = async () => {
      throw { name: "SequelizeUniqueConstraintError" };
    };
    await assert.rejects(friendships.updateCode(7, "TAKENCODE"), {
      code: "FRIEND_CODE_TAKEN",
    });
  } finally {
    db.Users.update = update;
  }
});

test("friend notifications show incoming invitations and accepted invitations for the requester", async () => {
  const findFriendships = db.Friendship.findAll;
  const findUsers = db.Users.findAll;
  const now = new Date("2026-12-15T10:00:00Z");
  try {
    db.Friendship.findAll = async ({ where }) => {
      assert.ok(where[require("sequelize").Op.or]);
      return [
        {
          friendshipId: 12,
          requesterId: 9,
          recipientId: 7,
          status: "pending",
          createdAt: now,
          invitationReadAt: null,
        },
        {
          friendshipId: 13,
          requesterId: 7,
          recipientId: 10,
          status: "accepted",
          acceptedAt: now,
          acceptanceReadAt: null,
        },
      ];
    };
    db.Users.findAll = async () => [
      { userId: 9, userName: "An" },
      { userId: 10, userName: "Bình" },
    ];
    const items = await friendships.listNotifications(7);
    assert.deepEqual(
      items.map(({ type, actorName, readAt }) => ({ type, actorName, readAt })),
      [
        { type: "friend_invitation", actorName: "An", readAt: null },
        { type: "friend_accepted", actorName: "Bình", readAt: null },
      ],
    );
  } finally {
    db.Friendship.findAll = findFriendships;
    db.Users.findAll = findUsers;
  }
});

test("marking friend notifications read is scoped to the correct recipient or requester", async () => {
  const update = db.Friendship.update;
  try {
    const roles = [];
    db.Friendship.update = async (_values, { where }) => {
      roles.push(where.recipientId ? "recipient" : "requester");
      assert.equal(where.recipientId || where.requesterId, 7);
      return [1];
    };
    assert.deepEqual(await friendships.markNotificationsRead(7, [12, 13]), {
      readCount: 2,
    });
    assert.deepEqual(roles, ["recipient", "requester"]);
    await assert.rejects(friendships.markNotificationsRead(7, [0]), {
      code: "INVALID_NOTIFICATIONS",
    });
  } finally {
    db.Friendship.update = update;
  }
});

test("only a member of an accepted friendship can unfriend", async () => {
  const findOne = db.Friendship.findOne;
  const destroy = db.Friendship.destroy;
  try {
    db.Friendship.findOne = async ({ where }) => {
      assert.equal(where.friendshipId, 12);
      assert.equal(where.status, "accepted");
      assert.deepEqual(where[require("sequelize").Op.or], [
        { requesterId: 7 },
        { recipientId: 7 },
      ]);
      return { requesterId: 7, recipientId: 9 };
    };
    db.Friendship.destroy = async ({ where }) => {
      assert.equal(where.status, "accepted");
      return 1;
    };
    assert.deepEqual(await friendships.unfriend(7, 12), {
      friendshipId: 12,
      otherUserId: 9,
    });
    db.Friendship.findOne = async () => null;
    db.Friendship.destroy = async () =>
      assert.fail("must not delete another user's friendship");
    await assert.rejects(friendships.unfriend(10, 12), {
      code: "FRIEND_NOT_FOUND",
    });
  } finally {
    db.Friendship.findOne = findOne;
    db.Friendship.destroy = destroy;
  }
});
