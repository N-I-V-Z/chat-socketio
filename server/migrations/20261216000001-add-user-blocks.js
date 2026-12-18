"use strict";

const { DataTypes } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "UserBlocks",
        {
          blockerId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            primaryKey: true,
            references: { model: "Users", key: "userId" },
          },
          blockedId: {
            type: DataTypes.INTEGER,
            allowNull: false,
            primaryKey: true,
            references: { model: "Users", key: "userId" },
          },
          createdAt: { type: DataTypes.DATE, allowNull: false },
          updatedAt: { type: DataTypes.DATE, allowNull: false },
        },
        { transaction },
      );
      await queryInterface.addIndex("UserBlocks", ["blockedId", "blockerId"], {
        name: "IX_UserBlocks_Reverse",
        transaction,
      });
      await queryInterface.addConstraint("UserBlocks", {
        fields: ["blockerId", "blockedId"],
        type: "check",
        name: "CK_UserBlocks_NoSelfBlock",
        where: queryInterface.sequelize.literal("[blockerId] <> [blockedId]"),
        transaction,
      });
    });
  },
  async down(queryInterface) {
    await queryInterface.dropTable("UserBlocks");
  },
};
