module.exports = function (sequelize, DataTypes) {
  return sequelize.define(
    "Friendship",
    {
      friendshipId: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
      },
      lowerUserId: { type: DataTypes.INTEGER, allowNull: false },
      higherUserId: { type: DataTypes.INTEGER, allowNull: false },
      requesterId: { type: DataTypes.INTEGER, allowNull: false },
      recipientId: { type: DataTypes.INTEGER, allowNull: false },
      status: { type: DataTypes.STRING(16), allowNull: false },
    },
    { tableName: "Friendships", schema: "dbo", timestamps: true },
  );
};
