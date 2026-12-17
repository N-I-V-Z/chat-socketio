"use strict";

const { DataTypes, Sequelize } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    await queryInterface.createTable("ConversationPreferences", {
      userId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        primaryKey: true,
        references: { model: "Users", key: "userId" },
        onDelete: "CASCADE",
      },
      conversationId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        primaryKey: true,
        references: { model: "Conversations", key: "conversationId" },
        onDelete: "CASCADE",
      },
      muted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      archived: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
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
    });
    await queryInterface.addIndex(
      "ConversationPreferences",
      ["conversationId", "userId"],
      {
        name: "IX_ConversationPreferences_Conversation_User",
      },
    );
  },
  async down(queryInterface) {
    await queryInterface.dropTable("ConversationPreferences");
  },
};
