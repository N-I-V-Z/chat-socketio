"use strict";

const { DataTypes } = require("sequelize");

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const column of [
        "acceptedAt",
        "invitationReadAt",
        "acceptanceReadAt",
      ]) {
        await queryInterface.addColumn(
          "Friendships",
          column,
          {
            type: DataTypes.DATE,
            allowNull: true,
          },
          { transaction },
        );
      }
      await queryInterface.sequelize.query(
        "UPDATE [dbo].[Friendships] SET [acceptedAt] = [updatedAt], [acceptanceReadAt] = [updatedAt] WHERE [status] = 'accepted'",
        { transaction },
      );
    });
  },
  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const column of [
        "acceptanceReadAt",
        "invitationReadAt",
        "acceptedAt",
      ])
        await queryInterface.removeColumn("Friendships", column, {
          transaction,
        });
    });
  },
};
