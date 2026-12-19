module.exports = function (sequelize, DataTypes) {
  return sequelize.define(
    "GroupMember",
    {
      memberId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
      },
      groupId: { type: DataTypes.INTEGER, allowNull: false },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      role: { type: DataTypes.STRING(16), allowNull: false },
      joinedAfterMessageId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0,
      },
      leftAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "GroupMembers",
      schema: "dbo",
      timestamps: true,
      indexes: [
        {
          name: "UX_GroupMembers_Active",
          unique: true,
          fields: ["groupId", "userId"],
          where: { leftAt: null },
        },
        {
          name: "IX_GroupMembers_User_Active",
          fields: ["userId", "leftAt", "groupId"],
        },
      ],
    },
  );
};
