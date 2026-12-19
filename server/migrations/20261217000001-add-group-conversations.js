"use strict";

const { DataTypes, QueryTypes } = require("sequelize");

const CONVERSATION_KIND_CHECK = "CK_Conversations_Kind";

async function countGroups(queryInterface) {
  const rows = await queryInterface.sequelize.query(
    "SELECT COUNT_BIG(1) AS [groupCount] FROM [dbo].[Groups]",
    { type: QueryTypes.SELECT },
  );
  const count = Number(rows[0]?.groupCount);
  if (!Number.isSafeInteger(count))
    throw new Error("Could not verify whether group conversations exist.");
  return count;
}

module.exports = {
  async up(queryInterface) {
    for (const table of [
      "Conversations",
      "ConversationParticipants",
      "Message",
      "Users",
    ]) {
      if (!(await queryInterface.tableExists(table)))
        throw new Error(
          `${table} must exist before adding group conversations.`,
        );
    }

    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "Conversations",
        "conversationKind",
        {
          type: DataTypes.STRING(16),
          allowNull: false,
          defaultValue: "direct",
        },
        { transaction },
      );
      await queryInterface.addConstraint("Conversations", {
        fields: ["conversationKind"],
        type: "check",
        name: CONVERSATION_KIND_CHECK,
        where: queryInterface.sequelize.literal(
          "[conversationKind] IN ('direct', 'group')",
        ),
        transaction,
      });

      await queryInterface.createTable(
        "Groups",
        {
          groupId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            autoIncrement: true,
            primaryKey: true,
          },
          conversationId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Conversations", key: "conversationId" },
            onDelete: "CASCADE",
          },
          name: { type: DataTypes.STRING(80), allowNull: false },
          ownerId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          createdAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: queryInterface.sequelize.literal("GETDATE()"),
          },
          updatedAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: queryInterface.sequelize.literal("GETDATE()"),
          },
        },
        { transaction },
      );
      await queryInterface.addIndex("Groups", ["conversationId"], {
        name: "UX_Groups_ConversationId",
        unique: true,
        transaction,
      });
      await queryInterface.addIndex("Groups", ["ownerId", "groupId"], {
        name: "IX_Groups_OwnerId_GroupId",
        transaction,
      });

      await queryInterface.createTable(
        "GroupMembers",
        {
          memberId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            autoIncrement: true,
            primaryKey: true,
          },
          groupId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Groups", key: "groupId" },
            onDelete: "CASCADE",
          },
          userId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          role: { type: DataTypes.STRING(16), allowNull: false },
          joinedAfterMessageId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            defaultValue: 0,
          },
          leftAt: { type: DataTypes.DATE, allowNull: true },
          createdAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: queryInterface.sequelize.literal("GETDATE()"),
          },
          updatedAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: queryInterface.sequelize.literal("GETDATE()"),
          },
        },
        { transaction },
      );
      await queryInterface.sequelize.query(
        "CREATE UNIQUE INDEX [UX_GroupMembers_Active] ON [dbo].[GroupMembers] ([groupId], [userId]) WHERE [leftAt] IS NULL",
        { transaction },
      );
      await queryInterface.addIndex(
        "GroupMembers",
        ["userId", "leftAt", "groupId"],
        {
          name: "IX_GroupMembers_User_Active",
          transaction,
        },
      );
      await queryInterface.addConstraint("GroupMembers", {
        fields: ["role"],
        type: "check",
        name: "CK_GroupMembers_Role",
        where: queryInterface.sequelize.literal(
          "[role] IN ('owner', 'admin', 'member')",
        ),
        transaction,
      });

      await queryInterface.createTable(
        "GroupInvitations",
        {
          invitationId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            autoIncrement: true,
            primaryKey: true,
          },
          groupId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Groups", key: "groupId" },
            onDelete: "CASCADE",
          },
          inviterId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          inviteeId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          status: { type: DataTypes.STRING(16), allowNull: false },
          respondedAt: { type: DataTypes.DATE, allowNull: true },
          createdAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: queryInterface.sequelize.literal("GETDATE()"),
          },
          updatedAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: queryInterface.sequelize.literal("GETDATE()"),
          },
        },
        { transaction },
      );
      await queryInterface.sequelize.query(
        "CREATE UNIQUE INDEX [UX_GroupInvitations_Pending] ON [dbo].[GroupInvitations] ([groupId], [inviteeId]) WHERE [status] = 'pending'",
        { transaction },
      );
      await queryInterface.addIndex(
        "GroupInvitations",
        ["inviteeId", "status", "invitationId"],
        { name: "IX_GroupInvitations_Invitee_Status", transaction },
      );
      await queryInterface.addConstraint("GroupInvitations", {
        fields: ["inviterId", "inviteeId", "status"],
        type: "check",
        name: "CK_GroupInvitations_Valid",
        where: queryInterface.sequelize.literal(
          "[inviterId] <> [inviteeId] AND [status] IN ('pending', 'accepted', 'declined', 'cancelled')",
        ),
        transaction,
      });
    });
  },

  async down(queryInterface) {
    if (!(await queryInterface.tableExists("Groups"))) return;
    if ((await countGroups(queryInterface)) > 0) {
      const error = new Error(
        "Group conversations contain data and cannot be rolled back safely.",
      );
      error.code = "GROUP_MIGRATION_HAS_DATA";
      throw error;
    }

    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("GroupInvitations", { transaction });
      await queryInterface.dropTable("GroupMembers", { transaction });
      await queryInterface.dropTable("Groups", { transaction });
      await queryInterface.removeConstraint(
        "Conversations",
        CONVERSATION_KIND_CHECK,
        { transaction },
      );
      await queryInterface.removeColumn("Conversations", "conversationKind", {
        transaction,
      });
    });
  },
};
