"use strict";

const { DataTypes } = require("sequelize");

const table = { tableName: "Users", schema: "dbo" };

module.exports = {
  async up(queryInterface) {
    const columns = await queryInterface.describeTable(table);
    if (!columns.avatarFileId) {
      await queryInterface.addColumn(table, "avatarFileId", {
        type: DataTypes.UUID,
        allowNull: true,
      });
    }
  },
  async down(queryInterface) {
    const columns = await queryInterface.describeTable(table);
    if (columns.avatarFileId)
      await queryInterface.removeColumn(table, "avatarFileId");
  },
};
