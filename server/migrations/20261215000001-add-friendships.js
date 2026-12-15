"use strict";

const { DataTypes, QueryTypes } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "Users",
        "friendCode",
        { type: DataTypes.STRING(32), allowNull: true },
        { transaction },
      );
      await queryInterface.sequelize.query(
        `UPDATE [dbo].[Users] SET [friendCode] = UPPER(SUBSTRING(REPLACE(CONVERT(varchar(36), NEWID()), '-', ''), 1, 20)) WHERE [friendCode] IS NULL`,
        { transaction },
      );
      const missing = await queryInterface.sequelize.query(
        `SELECT COUNT_BIG(1) AS [count] FROM [dbo].[Users] WHERE [friendCode] IS NULL`,
        { type: QueryTypes.SELECT, transaction },
      );
      if (Number(missing[0]?.count) !== 0)
        throw new Error("Could not backfill friend codes");
      await queryInterface.changeColumn(
        "Users",
        "friendCode",
        { type: DataTypes.STRING(32), allowNull: false },
        { transaction },
      );
      await queryInterface.addIndex("Users", ["friendCode"], {
        name: "UX_Users_FriendCode",
        unique: true,
        transaction,
      });
      await queryInterface.createTable(
        "Friendships",
        {
          friendshipId: {
            type: DataTypes.INTEGER,
            autoIncrement: true,
            primaryKey: true,
          },
          lowerUserId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          higherUserId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          requesterId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          recipientId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          status: { type: DataTypes.STRING(16), allowNull: false },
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
      await queryInterface.addIndex(
        "Friendships",
        ["lowerUserId", "higherUserId"],
        {
          name: "UX_Friendships_Pair",
          unique: true,
          transaction,
        },
      );
      await queryInterface.addIndex("Friendships", ["recipientId", "status"], {
        name: "IX_Friendships_Recipient_Status",
        transaction,
      });
      await queryInterface.addIndex("Friendships", ["requesterId", "status"], {
        name: "IX_Friendships_Requester_Status",
        transaction,
      });
      await queryInterface.addConstraint("Friendships", {
        fields: [
          "lowerUserId",
          "higherUserId",
          "requesterId",
          "recipientId",
          "status",
        ],
        type: "check",
        name: "CK_Friendships_ValidPair",
        where: queryInterface.sequelize.literal(
          "[lowerUserId] < [higherUserId] AND [requesterId] <> [recipientId] AND [requesterId] IN ([lowerUserId], [higherUserId]) AND [recipientId] IN ([lowerUserId], [higherUserId]) AND [status] IN ('pending', 'accepted')",
        ),
        transaction,
      });
    });
  },
  async down(queryInterface) {
    await queryInterface.dropTable("Friendships");
    await queryInterface.removeIndex("Users", "UX_Users_FriendCode");
    await queryInterface.removeColumn("Users", "friendCode");
  },
};
