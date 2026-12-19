const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const friendships = require("../services/friendshipService");
const groups = require("../services/groupService");
const notifications = require("../services/notificationService");
const {
  acquireGroupMessageOrderLock,
} = require("../services/groupMessageOrderLock");

function replace(target, key, value, restores) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

async function withStubs(callback) {
  const restores = [];
  const transaction = { id: "group-service-transaction" };
  replace(
    db.sequelize,
    "transaction",
    async (_options, handler) => handler(transaction),
    restores,
  );
  try {
    await callback({
      transaction,
      restores,
      replace: (target, key, value) => replace(target, key, value, restores),
    });
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
}

test("group creation keeps invitees pending and adds only the owner as a member", async () => {
  await withStubs(async ({ transaction, replace: stub }) => {
    const participants = [];
    const memberships = [];
    let createdInvitations;
    stub(db.Users, "findAll", async () => [{ userId: 9 }, { userId: 10 }]);
    stub(friendships, "requireFriend", async () => {});
    stub(db.Conversation, "create", async (values, options) => {
      assert.equal(values.conversationKind, "group");
      assert.equal(values.directPairKey, null);
      assert.equal(options.transaction, transaction);
      return { conversationId: 44 };
    });
    stub(db.Group, "create", async (values, options) => {
      assert.deepEqual(values, {
        conversationId: 44,
        name: "Design team",
        ownerId: 7,
      });
      assert.equal(options.transaction, transaction);
      return { groupId: 12, conversationId: 44, name: values.name };
    });
    stub(db.ConversationParticipant, "create", async (values) => {
      participants.push(values);
    });
    stub(db.GroupMember, "create", async (values) => {
      memberships.push(values);
    });
    stub(db.GroupInvitation, "bulkCreate", async (values) => {
      createdInvitations = values;
    });

    const result = await groups.createGroup(7, {
      name: "  Design team  ",
      inviteeIds: [9, 10],
    });

    assert.deepEqual(result, {
      groupId: 12,
      conversationId: 44,
      name: "Design team",
      invitations: [9, 10],
    });
    assert.deepEqual(participants, [{ conversationId: 44, userId: 7 }]);
    assert.deepEqual(memberships, [
      {
        groupId: 12,
        userId: 7,
        role: "owner",
        joinedAfterMessageId: 0,
      },
    ]);
    assert.deepEqual(
      createdInvitations.map(({ groupId, inviterId, inviteeId, status }) => ({
        groupId,
        inviterId,
        inviteeId,
        status,
      })),
      [9, 10].map((inviteeId) => ({
        groupId: 12,
        inviterId: 7,
        inviteeId,
        status: "pending",
      })),
    );
  });
});

test("group creation rejects a blank name before creating a conversation", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.Conversation, "create", async () => {
      assert.fail("invalid group name must be rejected before writes");
    });

    await assert.rejects(
      groups.createGroup(7, { name: "   ", inviteeIds: [9] }),
      { statusCode: 400, code: "INVALID_GROUP_NAME" },
    );
  });
});

test("group creation rejects a duplicate or self invitee", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.Conversation, "create", async () => {
      assert.fail(
        "invalid invitees must be rejected before creating a conversation",
      );
    });

    await assert.rejects(
      groups.createGroup(7, { name: "Team", inviteeIds: [9, 9] }),
      { statusCode: 400, code: "INVALID_GROUP_INVITEES" },
    );
    await assert.rejects(
      groups.createGroup(7, { name: "Team", inviteeIds: [7] }),
      { statusCode: 400, code: "INVALID_GROUP_INVITEES" },
    );
  });
});

test("group detail reports unread counts per active member without message content", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.Group, "findByPk", async () => ({
      groupId: 12,
      conversationId: 88,
      name: "Team",
      Members: [
        { userId: 7, role: "owner", User: { userName: "Owner" } },
        { userId: 9, role: "member", User: { userName: "An" } },
      ],
    }));
    stub(db.GroupMember, "findOne", async () => ({ role: "owner" }));
    stub(db.sequelize, "query", async (sql, options) => {
      assert.match(
        sql,
        /\[m\]\.\[MessageId\] > \[member\]\.\[joinedAfterMessageId\]/,
      );
      assert.equal(options.replacements.groupId, 12);
      return [{ userId: 9, unreadCount: 3 }];
    });
    const group = await groups.getGroup(12, 7);
    assert.deepEqual(
      group.Members.map(({ userId, unreadCount }) => [userId, unreadCount]),
      [
        [7, 0],
        [9, 3],
      ],
    );
    assert.equal(JSON.stringify(group).includes("MessageText"), false);
  });
});

test("a regular member cannot invite another user", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.Group, "findByPk", async () => ({ groupId: 12, ownerId: 7 }));
    stub(db.GroupMember, "findOne", async () => ({ role: "member" }));
    stub(db.GroupInvitation, "create", async () => {
      assert.fail("non-manager must not create an invitation");
    });

    await assert.rejects(groups.invite(12, 9, 10), {
      statusCode: 403,
      code: "GROUP_PERMISSION_DENIED",
    });
  });
});

test("group managers cannot invite users who are not accepted friends", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.Group, "findByPk", async () => ({ groupId: 12, ownerId: 7 }));
    stub(db.GroupMember, "findOne", async ({ where }) =>
      where.userId === 7 ? { role: "admin" } : null,
    );
    stub(friendships, "requireFriend", async () => {
      throw Object.assign(new Error("Friendship required"), {
        statusCode: 404,
        code: "FRIEND_NOT_FOUND",
      });
    });
    stub(db.GroupMember, "findOne", async ({ where }) =>
      where.leftAt === null && where.userId === 10 ? null : { role: "admin" },
    );
    stub(db.GroupInvitation, "create", async () => {
      assert.fail("nonfriend cannot receive a group invitation");
    });

    await assert.rejects(groups.invite(12, 9, 10), {
      statusCode: 404,
      code: "FRIEND_NOT_FOUND",
    });
  });
});

test("inviting a group member records a notification for the invitee", async () => {
  await withStubs(async ({ transaction, replace: stub }) => {
    stub(db.Group, "findByPk", async () => ({
      groupId: 12,
      conversationId: 88,
      name: "Design team",
      ownerId: 7,
    }));
    stub(db.GroupMember, "findOne", async ({ where }) =>
      where.userId === 7 ? { role: "admin" } : null,
    );
    stub(friendships, "requireFriend", async () => {});
    stub(db.GroupInvitation, "create", async (values, options) => {
      assert.deepEqual(values, {
        groupId: 12,
        inviterId: 7,
        inviteeId: 9,
        status: "pending",
      });
      assert.equal(options.transaction, transaction);
      return { invitationId: 31 };
    });
    stub(notifications, "recordGroupInvitation", async (...args) => {
      assert.deepEqual(args, [9, 7, 31, 88, transaction]);
    });

    const result = await groups.invite(12, 7, 9);

    assert.deepEqual(result, {
      invitationId: 31,
      groupId: 12,
      inviteeId: 9,
      groupName: "Design team",
      status: "pending",
    });
  });
});

test("acceptance locks message ordering and records the latest message as join cursor", async () => {
  await withStubs(async ({ transaction, replace: stub }) => {
    const order = [];
    stub(db.GroupInvitation, "findOne", async () => ({
      invitationId: 31,
      groupId: 12,
      inviterId: 7,
      inviteeId: 9,
      status: "pending",
    }));
    stub(db.GroupMember, "findOne", async () => null);
    stub(db.sequelize, "query", async (sql, options) => {
      order.push(sql.includes("sp_getapplock") ? "lock" : "cursor");
      assert.equal(options.transaction, transaction);
      return sql.includes("sp_getapplock")
        ? [{ lockResult: 0 }]
        : [{ latestMessageId: 51 }];
    });
    stub(db.GroupInvitation, "update", async (values, options) => {
      order.push("invitation");
      assert.deepEqual(values, {
        status: "accepted",
        respondedAt: values.respondedAt,
      });
      assert.equal(options.where.inviteeId, 9);
      assert.equal(options.where.status, "pending");
      return [1];
    });
    stub(db.GroupMember, "create", async (values) => {
      order.push("member");
      assert.deepEqual(values, {
        groupId: 12,
        userId: 9,
        role: "member",
        joinedAfterMessageId: 51,
      });
    });
    stub(db.ConversationParticipant, "create", async (values) => {
      order.push("participant");
      assert.deepEqual(values, { conversationId: 44, userId: 9 });
    });
    stub(db.Group, "findByPk", async () => ({
      groupId: 12,
      conversationId: 44,
      ownerId: 7,
    }));

    const result = await groups.respond(9, 31, "accept");

    assert.deepEqual(result, {
      invitationId: 31,
      groupId: 12,
      status: "accepted",
      otherUserIds: [7, 9],
    });
    assert.deepEqual(order, [
      "lock",
      "cursor",
      "invitation",
      "member",
      "participant",
    ]);
  });
});

test("owner cannot leave a group before transferring ownership", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.Group, "findByPk", async () => ({ groupId: 12, ownerId: 7 }));
    stub(db.GroupMember, "findOne", async () => ({ role: "owner" }));

    await assert.rejects(groups.leave(12, 7), {
      statusCode: 409,
      code: "GROUP_OWNER_TRANSFER_REQUIRED",
    });
  });
});

test("only the recorded owner can transfer ownership", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.Group, "findByPk", async () => ({ groupId: 12, ownerId: 7 }));
    stub(db.Group, "update", async () => {
      assert.fail("a nonowner must not update the group owner");
    });

    await assert.rejects(groups.transferOwner(12, 9, 10), {
      statusCode: 403,
      code: "GROUP_PERMISSION_DENIED",
    });
  });
});

test("owner transfer demotes the old owner and promotes an active member atomically", async () => {
  await withStubs(async ({ replace: stub }) => {
    const roleUpdates = [];
    stub(db.Group, "findByPk", async () => ({ groupId: 12, ownerId: 7 }));
    stub(db.GroupMember, "findOne", async ({ where }) => ({
      groupId: 12,
      userId: where.userId,
      role: where.userId === 7 ? "owner" : "member",
      leftAt: null,
    }));
    stub(db.sequelize, "query", async () => [{ lockResult: 0 }]);
    stub(db.Group, "update", async (values, options) => {
      assert.deepEqual(values, { ownerId: 9 });
      assert.equal(options.where.ownerId, 7);
      return [1];
    });
    stub(db.GroupMember, "update", async (values, options) => {
      roleUpdates.push({ values, where: options.where });
      return [1];
    });

    const result = await groups.transferOwner(12, 7, 9);

    assert.deepEqual(result, { groupId: 12, ownerId: 9, otherUserIds: [7, 9] });
    assert.deepEqual(
      roleUpdates.map(({ values }) => values.role),
      ["admin", "owner"],
    );
    assert.equal(roleUpdates[0].where.role, "owner");
    assert.equal(roleUpdates[1].where.userId, 9);
  });
});

test("only owner changes an active member between admin and member", async () => {
  await withStubs(async ({ replace: stub }) => {
    const updates = [];
    stub(db.Group, "findByPk", async () => ({ groupId: 12, name: "Team" }));
    stub(db.GroupMember, "findOne", async ({ where }) => ({
      groupId: 12,
      userId: where.userId,
      role: where.userId === 7 ? "owner" : "member",
      leftAt: null,
    }));
    stub(db.GroupMember, "update", async (values, options) => {
      updates.push({ values, options });
      return [1];
    });
    stub(db.GroupMember, "findAll", async () => [{ userId: 7 }, { userId: 9 }]);

    const result = await groups.setMemberRole(12, 7, 9, "admin");
    assert.equal(result.role, "admin");
    assert.deepEqual(result.otherUserIds, [7, 9]);
    assert.deepEqual(updates[0].values, { role: "admin" });
    assert.deepEqual(updates[0].options.where, {
      groupId: 12,
      userId: 9,
      leftAt: null,
    });
  });
});

test("a manager cannot remove another admin", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.Group, "findByPk", async () => ({ groupId: 12, ownerId: 7 }));
    stub(db.GroupMember, "findOne", async ({ where }) => ({
      role: where.userId === 9 ? "admin" : "admin",
    }));
    stub(db.GroupMember, "update", async () => {
      assert.fail("admin cannot remove another admin");
    });

    await assert.rejects(groups.removeMember(12, 9, 10), {
      statusCode: 403,
      code: "GROUP_PERMISSION_DENIED",
    });
  });
});

test("invitation acceptance fails if a concurrent transition already changed it", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.GroupInvitation, "findOne", async () => ({
      invitationId: 31,
      groupId: 12,
      inviterId: 7,
      inviteeId: 9,
      status: "pending",
    }));
    stub(db.GroupMember, "findOne", async () => null);
    stub(db.sequelize, "query", async (sql) =>
      sql.includes("sp_getapplock")
        ? [{ lockResult: 0 }]
        : [{ latestMessageId: 0 }],
    );
    stub(db.GroupInvitation, "update", async () => [0]);

    await assert.rejects(groups.respond(9, 31, "accept"), {
      statusCode: 409,
      code: "GROUP_INVITATION_CHANGED",
    });
  });
});

test("only the invited user can accept a group invitation", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.GroupInvitation, "findOne", async ({ where }) => {
      assert.equal(where.invitationId, 31);
      assert.equal(where.inviteeId, 10);
      return null;
    });

    await assert.rejects(groups.respond(10, 31, "accept"), {
      statusCode: 404,
      code: "GROUP_INVITATION_NOT_FOUND",
    });
  });
});

test("only the requester can cancel a pending group invitation", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.GroupInvitation, "update", async (values, options) => {
      assert.equal(values.status, "cancelled");
      assert.deepEqual(options.where, {
        invitationId: 31,
        inviterId: 9,
        status: "pending",
      });
      return [0];
    });

    await assert.rejects(groups.cancelInvitation(9, 31), {
      statusCode: 404,
      code: "GROUP_INVITATION_NOT_FOUND",
    });
  });
});

test("member removal fails closed when the active membership changed concurrently", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.Group, "findByPk", async () => ({
      groupId: 12,
      ownerId: 7,
      conversationId: 44,
    }));
    stub(db.GroupMember, "findOne", async ({ where }) => ({
      role: where.userId === 7 ? "owner" : "member",
    }));
    stub(db.sequelize, "query", async () => [{ lockResult: 0 }]);
    stub(db.GroupMember, "update", async () => [0]);
    stub(db.ConversationParticipant, "destroy", async () => {
      assert.fail(
        "participant row must only be removed after membership changes",
      );
    });

    await assert.rejects(groups.removeMember(12, 7, 9), {
      statusCode: 409,
      code: "GROUP_MEMBERSHIP_CHANGED",
    });
  });
});

test("group message ordering lock fails closed when SQL returns no result", async () => {
  await withStubs(async ({ replace: stub }) => {
    stub(db.sequelize, "query", async () => []);

    await assert.rejects(
      acquireGroupMessageOrderLock(12, { id: "lock-transaction" }),
      { statusCode: 409, code: "GROUP_BUSY" },
    );
  });
});
