"use strict";

const { DataTypes } = require("sequelize");

const columns = {
  replyToMessageId: { type: DataTypes.INTEGER, allowNull: true },
  editedAt: { type: DataTypes.DATE, allowNull: true },
  deletedAt: { type: DataTypes.DATE, allowNull: true },
  revision: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
};

module.exports = {
  async up(queryInterface) {
    for (const [name, definition] of Object.entries(columns))
      await queryInterface.addColumn("Message", name, definition);
    await queryInterface.addIndex("Message", ["replyToMessageId"], {
      name: "IX_Message_ReplyToMessageId",
    });
  },
  async down(queryInterface) {
    await queryInterface.removeIndex("Message", "IX_Message_ReplyToMessageId");
    for (const name of Object.keys(columns).reverse())
      await queryInterface.removeColumn("Message", name);
  },
};
