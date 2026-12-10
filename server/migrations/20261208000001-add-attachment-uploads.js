"use strict";

const { DataTypes, Sequelize } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    await queryInterface.createTable("AttachmentUploads", {
      uploadId: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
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
      originalName: { type: DataTypes.STRING(255), allowNull: false },
      contentType: { type: DataTypes.STRING(100), allowNull: false },
      sizeBytes: { type: DataTypes.BIGINT, allowNull: false },
      reservedBytes: { type: DataTypes.BIGINT, allowNull: false },
      nextOffset: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "receiving",
      },
      attachmentId: { type: DataTypes.UUID, allowNull: true },
      errorCode: { type: DataTypes.STRING(80), allowNull: true },
      cancelRequested: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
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
    });
    await queryInterface.addIndex(
      "AttachmentUploads",
      ["status", "createdAt"],
      { name: "IX_AttachmentUploads_Status_Created" },
    );
    await queryInterface.addIndex(
      "AttachmentUploads",
      ["uploaderId", "conversationId", "createdAt"],
      { name: "IX_AttachmentUploads_User_Conversation" },
    );
  },
  async down(queryInterface) {
    await queryInterface.dropTable("AttachmentUploads");
  },
};
