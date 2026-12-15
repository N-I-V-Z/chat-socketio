"use strict";

const { DataTypes } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "Notifications",
        {
          notificationId: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
          },
          userId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          actorId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          type: { type: DataTypes.STRING(32), allowNull: false },
          subjectId: { type: DataTypes.INTEGER, allowNull: false },
          conversationId: { type: DataTypes.INTEGER, allowNull: true },
          createdAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: queryInterface.sequelize.literal("GETDATE()"),
          },
          readAt: { type: DataTypes.DATE, allowNull: true },
        },
        { transaction },
      );
      await queryInterface.addIndex(
        "Notifications",
        ["userId", "notificationId"],
        { name: "IX_Notifications_User_Id", transaction },
      );
      await queryInterface.addIndex(
        "Notifications",
        ["userId", "type", "subjectId"],
        {
          name: "UX_Notifications_User_Type_Subject",
          unique: true,
          transaction,
        },
      );
      await queryInterface.addIndex(
        "Notifications",
        ["userId", "type", "readAt"],
        { name: "IX_Notifications_User_Type_Read", transaction },
      );
      await queryInterface.addConstraint("Notifications", {
        fields: ["type"],
        type: "check",
        name: "CK_Notifications_Type",
        where: queryInterface.sequelize.literal(
          "[type] IN ('message', 'friend_invitation', 'friend_accepted')",
        ),
        transaction,
      });

      await queryInterface.sequelize.query(
        `
        INSERT INTO [dbo].[Notifications] ([userId], [actorId], [type], [subjectId], [createdAt], [readAt])
        SELECT [recipientId], [requesterId], 'friend_invitation', [friendshipId], [createdAt],
          CASE WHEN [status] = 'accepted' THEN COALESCE([invitationReadAt], [acceptedAt]) ELSE [invitationReadAt] END
        FROM [dbo].[Friendships];
        INSERT INTO [dbo].[Notifications] ([userId], [actorId], [type], [subjectId], [createdAt], [readAt])
        SELECT [requesterId], [recipientId], 'friend_accepted', [friendshipId], [acceptedAt], [acceptanceReadAt]
        FROM [dbo].[Friendships] WHERE [status] = 'accepted' AND [acceptedAt] IS NOT NULL;
      `,
        { transaction },
      );

      await queryInterface.sequelize.query(
        `
        INSERT INTO [dbo].[Notifications] ([userId], [actorId], [type], [subjectId], [conversationId], [createdAt], [readAt])
        SELECT [recipient].[userId], [m].[SenderId], 'message', [m].[MessageId], [m].[ConversationId],
          COALESCE([m].[Timestamp], GETDATE()), [rr].[readAt]
        FROM [dbo].[Message] AS [m]
        INNER JOIN [dbo].[ConversationParticipants] AS [recipient]
          ON [recipient].[conversationId] = [m].[ConversationId] AND [recipient].[userId] <> [m].[SenderId]
        LEFT JOIN [dbo].[MessageReadReceipts] AS [rr]
          ON [rr].[MessageId] = [m].[MessageId] AND [rr].[UserId] = [recipient].[userId]
      `,
        { transaction },
      );
    });
  },
  async down(queryInterface) {
    await queryInterface.dropTable("Notifications");
  },
};
