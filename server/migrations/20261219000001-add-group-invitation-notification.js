"use strict";

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeConstraint(
        "Notifications",
        "CK_Notifications_Type",
        { transaction },
      );
      await queryInterface.addConstraint("Notifications", {
        fields: ["type"],
        type: "check",
        name: "CK_Notifications_Type",
        where: queryInterface.sequelize.literal(
          "[type] IN ('message', 'friend_invitation', 'friend_accepted', 'group_invitation')",
        ),
        transaction,
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeConstraint(
        "Notifications",
        "CK_Notifications_Type",
        { transaction },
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
    });
  },
};
