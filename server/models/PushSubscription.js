module.exports = function (sequelize, DataTypes) {
  return sequelize.define(
    "PushSubscription",
    {
      subscriptionId: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
      },
      userId: { type: DataTypes.INTEGER, allowNull: false },
      familyId: { type: DataTypes.UUID, allowNull: false },
      endpointHash: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
      },
      endpoint: { type: DataTypes.TEXT, allowNull: false },
      p256dh: { type: DataTypes.STRING(512), allowNull: false },
      auth: { type: DataTypes.STRING(512), allowNull: false },
      createdAt: { type: DataTypes.DATE, allowNull: false },
    },
    { tableName: "PushSubscriptions", schema: "dbo", timestamps: false },
  );
};
