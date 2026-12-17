module.exports = function (sequelize, DataTypes) {
  return sequelize.define(
    "ConversationPreference",
    {
      userId: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
      conversationId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        primaryKey: true,
      },
      muted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      archived: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
    },
    { tableName: "ConversationPreferences", schema: "dbo", timestamps: true },
  );
};
