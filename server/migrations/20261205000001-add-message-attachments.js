"use strict";

const { DataTypes, Sequelize, Op } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.changeColumn(
        "Message",
        "MessageText",
        {
          type: DataTypes.TEXT,
          allowNull: true,
        },
        { transaction },
      );
      await queryInterface.addColumn(
        "Message",
        "clientMessageId",
        {
          type: DataTypes.UUID,
          allowNull: true,
        },
        { transaction },
      );
      await queryInterface.addIndex(
        "Message",
        ["SenderId", "clientMessageId"],
        {
          unique: true,
          name: "UX_Message_Sender_ClientMessageId",
          where: { clientMessageId: { [Op.ne]: null } },
          transaction,
        },
      );
      await queryInterface.createTable(
        "MessageAttachments",
        {
          attachmentId: {
            type: DataTypes.UUID,
            primaryKey: true,
            allowNull: false,
          },
          fileId: { type: DataTypes.UUID, allowNull: false, unique: true },
          conversationId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Conversations", key: "conversationId" },
          },
          uploaderId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            references: { model: "Users", key: "userId" },
          },
          MessageId: {
            type: DataTypes.INTEGER,
            allowNull: true,
            references: { model: "Message", key: "MessageId" },
          },
          originalName: { type: DataTypes.STRING(255), allowNull: false },
          contentType: { type: DataTypes.STRING(100), allowNull: false },
          sizeBytes: { type: DataTypes.BIGINT, allowNull: false },
          position: { type: DataTypes.INTEGER, allowNull: true },
          expiresAt: { type: DataTypes.DATE, allowNull: false },
          cleanupState: {
            type: DataTypes.STRING(20),
            allowNull: false,
            defaultValue: "pending",
          },
          createdAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: Sequelize.literal("GETDATE()"),
          },
          updatedAt: {
            type: DataTypes.DATE,
            allowNull: false,
            defaultValue: Sequelize.literal("GETDATE()"),
          },
        },
        { transaction },
      );
      await queryInterface.addIndex(
        "MessageAttachments",
        ["MessageId", "position"],
        { name: "IX_MessageAttachments_Message_Position", transaction },
      );
      await queryInterface.addIndex(
        "MessageAttachments",
        ["cleanupState", "expiresAt"],
        { name: "IX_MessageAttachments_Cleanup", transaction },
      );
      await queryInterface.addIndex(
        "MessageAttachments",
        [
          "uploaderId",
          "conversationId",
          "MessageId",
          "cleanupState",
          "expiresAt",
        ],
        { name: "IX_MessageAttachments_PendingByUploader", transaction },
      );
    });
  },
  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("MessageAttachments", { transaction });
      await queryInterface.removeIndex(
        "Message",
        "UX_Message_Sender_ClientMessageId",
        { transaction },
      );
      await queryInterface.removeColumn("Message", "clientMessageId", {
        transaction,
      });
      await queryInterface.changeColumn(
        "Message",
        "MessageText",
        { type: DataTypes.TEXT, allowNull: false },
        { transaction },
      );
    });
  },
};
