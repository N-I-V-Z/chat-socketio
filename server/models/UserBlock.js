module.exports = function (sequelize, DataTypes) {
  return sequelize.define(
    "UserBlock",
    {
      blockerId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        primaryKey: true,
      },
      blockedId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        primaryKey: true,
      },
    },
    { tableName: "UserBlocks", schema: "dbo", timestamps: true },
  );
};
