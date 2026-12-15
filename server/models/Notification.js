module.exports = function (sequelize, DataTypes) {
  return sequelize.define(
    "Notification",
    {
      notificationId: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      actorId: { type: DataTypes.INTEGER, allowNull: false },
      type: { type: DataTypes.STRING(32), allowNull: false },
      subjectId: { type: DataTypes.INTEGER, allowNull: false },
      conversationId: { type: DataTypes.INTEGER, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      readAt: { type: DataTypes.DATE, allowNull: true },
    },
    { tableName: "Notifications", schema: "dbo", timestamps: false },
  );
};
