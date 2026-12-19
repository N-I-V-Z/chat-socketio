const { Op, QueryTypes } = require("sequelize");
const db = require("../models");
const friendshipService = require("./friendshipService");
const groupAccessService = require("./groupAccessService");
const { acquireGroupMessageOrderLock } = require("./groupMessageOrderLock");
const notifications = require("./notificationService");
const httpError = require("../utils/httpError");

const ROLES = new Set(["owner", "admin", "member"]);

function id(value, code = "GROUP_NOT_FOUND") {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1)
    throw httpError(404, code, "Group not found");
  return parsed;
}

function groupError(statusCode, code, message) {
  return httpError(statusCode, code, message);
}

function plain(row) {
  return row?.get ? row.get({ plain: true }) : row;
}

async function requireGroup(groupId, transaction) {
  const group = await db.Group.findByPk(groupId, { transaction });
  if (!group) throw groupError(404, "GROUP_NOT_FOUND", "Group not found");
  return group;
}

async function requireManager(groupId, actorId, transaction) {
  const group = await requireGroup(groupId, transaction);
  const membership = await groupAccessService.requireActiveGroupMember(
    groupId,
    actorId,
    transaction,
  );
  if (!ROLES.has(membership.role) || membership.role === "member")
    throw groupError(
      403,
      "GROUP_PERMISSION_DENIED",
      "Only group owners and admins can manage members",
    );
  return { group, membership };
}

async function activeMemberIds(groupId, transaction) {
  const rows = await db.GroupMember.findAll({
    attributes: ["userId"],
    where: { groupId, leftAt: null },
    transaction,
  });
  return rows.map(({ userId }) => Number(userId));
}

async function createGroup(ownerId, { name, inviteeIds } = {}) {
  const owner = id(ownerId, "INVALID_GROUP_OWNER");
  const normalizedName = typeof name === "string" ? name.trim() : "";
  if (!normalizedName || normalizedName.length > 80)
    throw groupError(
      400,
      "INVALID_GROUP_NAME",
      "Group name must be 1–80 characters",
    );
  if (
    !Array.isArray(inviteeIds) ||
    inviteeIds.length === 0 ||
    inviteeIds.some(
      (value) => !Number.isSafeInteger(Number(value)) || Number(value) < 1,
    )
  )
    throw groupError(
      400,
      "INVALID_GROUP_INVITEES",
      "Choose at least one valid friend to invite",
    );

  const invitees = inviteeIds.map(Number);
  if (new Set(invitees).size !== invitees.length || invitees.includes(owner))
    throw groupError(
      400,
      "INVALID_GROUP_INVITEES",
      "Group invitees must be unique and cannot include the owner",
    );

  return db.sequelize.transaction(
    {
      isolationLevel: db.Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    },
    async (transaction) => {
      const users = await db.Users.findAll({
        attributes: ["userId"],
        where: { userId: invitees },
        transaction,
      });
      const found = new Set(users.map(({ userId }) => Number(userId)));
      if (invitees.some((userId) => !found.has(userId)))
        throw groupError(
          404,
          "USER_NOT_FOUND",
          "One or more invitees were not found",
        );

      for (const inviteeId of invitees)
        await friendshipService.requireFriend(owner, inviteeId, transaction);

      const conversation = await db.Conversation.create(
        { directPairKey: null, conversationKind: "group" },
        { transaction },
      );
      const group = await db.Group.create(
        {
          conversationId: conversation.conversationId,
          name: normalizedName,
          ownerId: owner,
        },
        { transaction },
      );
      await db.ConversationParticipant.create(
        { conversationId: conversation.conversationId, userId: owner },
        { transaction },
      );
      await db.GroupMember.create(
        {
          groupId: group.groupId,
          userId: owner,
          role: "owner",
          joinedAfterMessageId: 0,
        },
        { transaction },
      );
      await db.GroupInvitation.bulkCreate(
        invitees.map((inviteeId) => ({
          groupId: group.groupId,
          inviterId: owner,
          inviteeId,
          status: "pending",
        })),
        { transaction },
      );

      return {
        groupId: Number(group.groupId),
        conversationId: Number(conversation.conversationId),
        name: normalizedName,
        invitations: invitees,
      };
    },
  );
}

async function listGroups(userId) {
  const memberId = id(userId, "INVALID_USER_ID");
  const rows = await db.GroupMember.findAll({
    where: { userId: memberId, leftAt: null },
    attributes: ["groupId", "role", "joinedAfterMessageId"],
    include: [
      {
        model: db.Group,
        as: "Group",
        attributes: [
          "groupId",
          "conversationId",
          "name",
          "ownerId",
          "updatedAt",
        ],
      },
    ],
    order: [[{ model: db.Group, as: "Group" }, "updatedAt", "DESC"]],
  });
  return rows.map((row) => ({
    ...plain(row.Group),
    myRole: row.role,
    joinedAfterMessageId: Number(row.joinedAfterMessageId),
  }));
}

async function getGroup(groupId, userId) {
  const groupKey = id(groupId);
  const memberId = id(userId, "INVALID_USER_ID");
  const membership = await groupAccessService.requireActiveGroupMember(
    groupKey,
    memberId,
  );
  const group = await db.Group.findByPk(groupKey, {
    attributes: ["groupId", "conversationId", "name", "ownerId", "createdAt"],
    include: [
      {
        model: db.GroupMember,
        as: "Members",
        where: { leftAt: null },
        required: false,
        attributes: ["userId", "role", "joinedAfterMessageId", "createdAt"],
        include: [
          {
            model: db.Users,
            as: "User",
            attributes: ["userId", "userName", "avatarFileId"],
          },
        ],
      },
    ],
  });
  if (!group) throw groupError(404, "GROUP_NOT_FOUND", "Group not found");
  const unreadRows = await db.sequelize.query(
    `SELECT [member].[userId], COUNT([m].[MessageId]) AS [unreadCount]
    FROM [dbo].[GroupMembers] AS [member]
    LEFT JOIN [dbo].[Message] AS [m]
      ON [m].[ConversationId] = :conversationId
      AND [m].[MessageId] > [member].[joinedAfterMessageId]
      AND [m].[SenderId] <> [member].[userId]
      AND [m].[deletedAt] IS NULL
    LEFT JOIN [dbo].[MessageReadReceipts] AS [receipt]
      ON [receipt].[MessageId] = [m].[MessageId]
      AND [receipt].[UserId] = [member].[userId]
    WHERE [member].[groupId] = :groupId
      AND [member].[leftAt] IS NULL
      AND [receipt].[MessageId] IS NULL
    GROUP BY [member].[userId];`,
    {
      replacements: {
        groupId: groupKey,
        conversationId: Number(group.conversationId),
      },
      type: QueryTypes.SELECT,
    },
  );
  const unreadByUser = new Map(
    unreadRows.map((row) => [Number(row.userId), Number(row.unreadCount)]),
  );
  const result = plain(group);
  return {
    ...result,
    Members: (result.Members || []).map((member) => ({
      ...member,
      unreadCount: unreadByUser.get(Number(member.userId)) || 0,
    })),
    myRole: membership.role,
  };
}

async function listMyInvitations(userId) {
  const memberId = id(userId, "INVALID_USER_ID");
  const rows = await db.GroupInvitation.findAll({
    where: {
      status: "pending",
      [Op.or]: [{ inviteeId: memberId }, { inviterId: memberId }],
    },
    include: [
      { model: db.Group, as: "Group", attributes: ["groupId", "name"] },
      { model: db.Users, as: "Inviter", attributes: ["userId", "userName"] },
      { model: db.Users, as: "Invitee", attributes: ["userId", "userName"] },
    ],
    order: [["createdAt", "DESC"]],
  });
  return rows.map(plain);
}

async function listGroupInvitations(groupId, actorId) {
  const groupKey = id(groupId);
  const managerId = id(actorId, "INVALID_USER_ID");
  await requireManager(groupKey, managerId);
  const rows = await db.GroupInvitation.findAll({
    where: { groupId: groupKey, status: "pending" },
    include: [
      { model: db.Users, as: "Invitee", attributes: ["userId", "userName"] },
    ],
    order: [["createdAt", "ASC"]],
  });
  return rows.map(plain);
}

async function invite(groupId, actorId, inviteeId) {
  const groupKey = id(groupId);
  const actor = id(actorId, "INVALID_USER_ID");
  const invitee = id(inviteeId, "INVALID_USER_ID");
  if (actor === invitee)
    throw groupError(
      400,
      "INVALID_GROUP_INVITEE",
      "You cannot invite yourself",
    );

  return db.sequelize.transaction(
    {
      isolationLevel: db.Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    },
    async (transaction) => {
      const { group } = await requireManager(groupKey, actor, transaction);
      const existingMember = await db.GroupMember.findOne({
        where: { groupId: groupKey, userId: invitee, leftAt: null },
        transaction,
      });
      if (existingMember)
        throw groupError(
          409,
          "ALREADY_GROUP_MEMBER",
          "User is already a group member",
        );
      await friendshipService.requireFriend(actor, invitee, transaction);
      let invitation;
      try {
        invitation = await db.GroupInvitation.create(
          {
            groupId: groupKey,
            inviterId: actor,
            inviteeId: invitee,
            status: "pending",
          },
          { transaction },
        );
      } catch (error) {
        if (
          error.name === "SequelizeUniqueConstraintError" ||
          [2601, 2627].includes(error.parent?.number)
        )
          throw groupError(
            409,
            "GROUP_INVITATION_EXISTS",
            "An invitation is already pending",
          );
        throw error;
      }
      await notifications.recordGroupInvitation(
        invitee,
        actor,
        invitation.invitationId,
        group.conversationId,
        transaction,
      );
      return {
        invitationId: Number(invitation.invitationId),
        groupId: groupKey,
        inviteeId: invitee,
        groupName: group.name,
        status: "pending",
      };
    },
  );
}

async function respond(userId, invitationId, action) {
  const actor = id(userId, "INVALID_USER_ID");
  const invitationKey = id(invitationId, "GROUP_INVITATION_NOT_FOUND");
  if (!["accept", "decline"].includes(action))
    throw groupError(
      400,
      "INVALID_GROUP_INVITATION_ACTION",
      "Invalid invitation action",
    );

  return db.sequelize.transaction(
    {
      isolationLevel: db.Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    },
    async (transaction) => {
      const invitation = await db.GroupInvitation.findOne({
        where: {
          invitationId: invitationKey,
          inviteeId: actor,
          status: "pending",
        },
        transaction,
      });
      if (!invitation)
        throw groupError(
          404,
          "GROUP_INVITATION_NOT_FOUND",
          "Invitation not found",
        );

      let joinedAfterMessageId = 0;
      let group;
      if (action === "accept") {
        group = await requireGroup(Number(invitation.groupId), transaction);
        const active = await db.GroupMember.findOne({
          where: { groupId: invitation.groupId, userId: actor, leftAt: null },
          transaction,
        });
        if (active)
          throw groupError(
            409,
            "ALREADY_GROUP_MEMBER",
            "You are already a group member",
          );
        await acquireGroupMessageOrderLock(invitation.groupId, transaction);
        const latest = await db.sequelize.query(
          "SELECT ISNULL(MAX([MessageId]), 0) AS [latestMessageId] FROM [dbo].[Message] WHERE [ConversationId] = :conversationId",
          {
            replacements: { conversationId: group.conversationId },
            type: require("sequelize").QueryTypes.SELECT,
            transaction,
          },
        );
        joinedAfterMessageId = Number(latest[0]?.latestMessageId || 0);
      }

      const nextStatus = action === "accept" ? "accepted" : "declined";
      const [updated] = await db.GroupInvitation.update(
        { status: nextStatus, respondedAt: new Date() },
        {
          where: {
            invitationId: invitationKey,
            inviteeId: actor,
            status: "pending",
          },
          transaction,
        },
      );
      if (updated !== 1)
        throw groupError(
          409,
          "GROUP_INVITATION_CHANGED",
          "Invitation has already changed",
        );

      if (action === "accept") {
        await db.GroupMember.create(
          {
            groupId: Number(invitation.groupId),
            userId: actor,
            role: "member",
            joinedAfterMessageId,
          },
          { transaction },
        );
        await db.ConversationParticipant.create(
          {
            conversationId: Number(group.conversationId),
            userId: actor,
          },
          { transaction },
        );
      }

      return {
        invitationId: invitationKey,
        groupId: Number(invitation.groupId),
        status: nextStatus,
        otherUserIds: [Number(invitation.inviterId), actor],
      };
    },
  );
}

async function cancelInvitation(userId, invitationId) {
  const actor = id(userId, "INVALID_USER_ID");
  const invitationKey = id(invitationId, "GROUP_INVITATION_NOT_FOUND");
  const [updated] = await db.GroupInvitation.update(
    { status: "cancelled", respondedAt: new Date() },
    {
      where: {
        invitationId: invitationKey,
        inviterId: actor,
        status: "pending",
      },
    },
  );
  if (updated !== 1)
    throw groupError(404, "GROUP_INVITATION_NOT_FOUND", "Invitation not found");
  return { invitationId: invitationKey, status: "cancelled" };
}

async function removeMember(groupId, actorId, userId) {
  const groupKey = id(groupId);
  const actor = id(actorId, "INVALID_USER_ID");
  const target = id(userId, "INVALID_USER_ID");
  return db.sequelize.transaction(
    {
      isolationLevel: db.Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    },
    async (transaction) => {
      const { group } = await requireManager(groupKey, actor, transaction);
      const member = await groupAccessService.requireActiveGroupMember(
        groupKey,
        target,
        transaction,
      );
      if (member.role === "owner")
        throw groupError(
          409,
          "GROUP_OWNER_CANNOT_BE_REMOVED",
          "Transfer ownership before removing the owner",
        );
      if (
        member.role === "admin" &&
        (
          await groupAccessService.requireActiveGroupMember(
            groupKey,
            actor,
            transaction,
          )
        ).role !== "owner"
      )
        throw groupError(
          403,
          "GROUP_PERMISSION_DENIED",
          "Only the owner can remove an admin",
        );
      await acquireGroupMessageOrderLock(groupKey, transaction);
      const [updated] = await db.GroupMember.update(
        { leftAt: new Date() },
        {
          where: { groupId: groupKey, userId: target, leftAt: null },
          transaction,
        },
      );
      if (updated !== 1)
        throw groupError(
          409,
          "GROUP_MEMBERSHIP_CHANGED",
          "Membership has already changed",
        );
      await db.ConversationParticipant.destroy({
        where: { conversationId: group.conversationId, userId: target },
        transaction,
      });
      return {
        groupId: groupKey,
        userId: target,
        otherUserIds: [actor, target],
      };
    },
  );
}

async function setMemberRole(groupId, actorId, userId, role) {
  const groupKey = id(groupId);
  const actor = id(actorId, "INVALID_USER_ID");
  const target = id(userId, "INVALID_USER_ID");
  if (!["admin", "member"].includes(role))
    throw groupError(400, "INVALID_GROUP_ROLE", "Invalid group role");
  return db.sequelize.transaction(
    {
      isolationLevel: db.Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    },
    async (transaction) => {
      const { group } = await requireManager(groupKey, actor, transaction);
      const actorMembership = await groupAccessService.requireActiveGroupMember(
        groupKey,
        actor,
        transaction,
      );
      if (actorMembership.role !== "owner")
        throw groupError(
          403,
          "GROUP_PERMISSION_DENIED",
          "Only the owner can change member roles",
        );
      const member = await groupAccessService.requireActiveGroupMember(
        groupKey,
        target,
        transaction,
      );
      if (member.role === "owner")
        throw groupError(
          409,
          "GROUP_OWNER_ROLE_FIXED",
          "The owner role cannot be changed",
        );
      const [updated] = await db.GroupMember.update(
        { role },
        {
          where: { groupId: groupKey, userId: target, leftAt: null },
          transaction,
        },
      );
      if (updated !== 1)
        throw groupError(
          409,
          "GROUP_MEMBER_CHANGED",
          "Group member changed; retry",
        );
      return {
        groupId: groupKey,
        groupName: group.name,
        userId: target,
        role,
        otherUserIds: await activeMemberIds(groupKey, transaction),
      };
    },
  );
}

async function transferOwner(groupId, ownerId, newOwnerId) {
  const groupKey = id(groupId);
  const owner = id(ownerId, "INVALID_USER_ID");
  const nextOwner = id(newOwnerId, "INVALID_USER_ID");
  if (owner === nextOwner)
    throw groupError(400, "INVALID_GROUP_OWNER", "Choose another group member");

  return db.sequelize.transaction(
    {
      isolationLevel: db.Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    },
    async (transaction) => {
      const group = await requireGroup(groupKey, transaction);
      if (Number(group.ownerId) !== owner)
        throw groupError(
          403,
          "GROUP_PERMISSION_DENIED",
          "Only the owner can transfer ownership",
        );
      const currentOwner = await groupAccessService.requireActiveGroupMember(
        groupKey,
        owner,
        transaction,
      );
      const nextMembership = await groupAccessService.requireActiveGroupMember(
        groupKey,
        nextOwner,
        transaction,
      );
      if (currentOwner.role !== "owner" || nextMembership.role === "owner")
        throw groupError(
          409,
          "GROUP_MEMBERSHIP_CHANGED",
          "Group ownership has changed",
        );
      await acquireGroupMessageOrderLock(groupKey, transaction);
      const [updatedGroup] = await db.Group.update(
        { ownerId: nextOwner },
        { where: { groupId: groupKey, ownerId: owner }, transaction },
      );
      if (updatedGroup !== 1)
        throw groupError(
          409,
          "GROUP_OWNERSHIP_CHANGED",
          "Group ownership has changed",
        );
      const [demoted] = await db.GroupMember.update(
        { role: "admin" },
        {
          where: {
            groupId: groupKey,
            userId: owner,
            role: "owner",
            leftAt: null,
          },
          transaction,
        },
      );
      const [promoted] = await db.GroupMember.update(
        { role: "owner" },
        {
          where: { groupId: groupKey, userId: nextOwner, leftAt: null },
          transaction,
        },
      );
      if (demoted !== 1 || promoted !== 1)
        throw groupError(
          409,
          "GROUP_OWNERSHIP_CHANGED",
          "Group ownership has changed",
        );
      return {
        groupId: groupKey,
        ownerId: nextOwner,
        otherUserIds: [owner, nextOwner],
      };
    },
  );
}

async function leave(groupId, userId) {
  const groupKey = id(groupId);
  const memberId = id(userId, "INVALID_USER_ID");
  return db.sequelize.transaction(
    {
      isolationLevel: db.Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    },
    async (transaction) => {
      const group = await requireGroup(groupKey, transaction);
      const membership = await groupAccessService.requireActiveGroupMember(
        groupKey,
        memberId,
        transaction,
      );
      if (membership.role === "owner" || Number(group.ownerId) === memberId)
        throw groupError(
          409,
          "GROUP_OWNER_TRANSFER_REQUIRED",
          "Transfer group ownership before leaving",
        );
      await acquireGroupMessageOrderLock(groupKey, transaction);
      const [updated] = await db.GroupMember.update(
        { leftAt: new Date() },
        {
          where: { groupId: groupKey, userId: memberId, leftAt: null },
          transaction,
        },
      );
      if (updated !== 1)
        throw groupError(
          409,
          "GROUP_MEMBERSHIP_CHANGED",
          "Membership has already changed",
        );
      await db.ConversationParticipant.destroy({
        where: { conversationId: group.conversationId, userId: memberId },
        transaction,
      });
      return { groupId: groupKey, userId: memberId, otherUserIds: [memberId] };
    },
  );
}

module.exports = {
  createGroup,
  listGroups,
  getGroup,
  listMyInvitations,
  listGroupInvitations,
  invite,
  respond,
  cancelInvitation,
  removeMember,
  setMemberRole,
  transferOwner,
  leave,
};
