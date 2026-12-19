module.exports = function (sequelize, DataTypes) {
  return sequelize.define(
    "GroupInvitation",
    {
      invitationId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        autoIncrement: true,
        primaryKey: true,
      },
      groupId: { type: DataTypes.INTEGER, allowNull: false },
      inviterId: { type: DataTypes.INTEGER, allowNull: false },
      inviteeId: { type: DataTypes.INTEGER, allowNull: false },
      status: { type: DataTypes.STRING(16), allowNull: false },
      respondedAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "GroupInvitations",
      schema: "dbo",
      timestamps: true,
      indexes: [
        {
          name: "UX_GroupInvitations_Pending",
          unique: true,
          fields: ["groupId", "inviteeId"],
          where: { status: "pending" },
        },
        {
          name: "IX_GroupInvitations_Invitee_Status",
          fields: ["inviteeId", "status", "invitationId"],
        },
      ],
    },
  );
};
