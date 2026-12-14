"use strict";

const { DataTypes } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    await queryInterface.createTable("PushSubscriptions", {
      subscriptionId: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      userId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Users", key: "userId" },
        onDelete: "CASCADE",
      },
      familyId: { type: DataTypes.UUID, allowNull: false },
      endpointHash: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      endpoint: { type: DataTypes.TEXT, allowNull: false },
      p256dh: { type: DataTypes.STRING(512), allowNull: false },
      auth: { type: DataTypes.STRING(512), allowNull: false },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    });
    await queryInterface.addIndex("PushSubscriptions", ["userId"], {
      name: "IX_PushSubscriptions_UserId",
    });
    await queryInterface.addIndex("PushSubscriptions", ["familyId"], {
      name: "IX_PushSubscriptions_FamilyId",
    });
  },
  async down(queryInterface) {
    await queryInterface.dropTable("PushSubscriptions");
  },
};
