module.exports = function (sequelize, DataTypes) {
  return sequelize.define(
    "Group",
    {
      groupId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
      },
      conversationId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true,
      },
      name: { type: DataTypes.STRING(80), allowNull: false },
      ownerId: { type: DataTypes.INTEGER, allowNull: false },
    },
    {
      tableName: "Groups",
      schema: "dbo",
      timestamps: true,
      indexes: [
        {
          name: "UX_Groups_ConversationId",
          unique: true,
          fields: ["conversationId"],
        },
        { name: "IX_Groups_OwnerId_GroupId", fields: ["ownerId", "groupId"] },
      ],
    },
  );
};
