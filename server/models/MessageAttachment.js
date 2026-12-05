module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    "MessageAttachment",
    {
      attachmentId: {
        type: DataTypes.UUID,
        primaryKey: true,
        allowNull: false,
      },
      fileId: { type: DataTypes.UUID, allowNull: false, unique: true },
      conversationId: { type: DataTypes.INTEGER, allowNull: false },
      uploaderId: { type: DataTypes.INTEGER, allowNull: false },
      MessageId: { type: DataTypes.INTEGER, allowNull: true },
      originalName: { type: DataTypes.STRING(255), allowNull: false },
      contentType: { type: DataTypes.STRING(100), allowNull: false },
      sizeBytes: { type: DataTypes.BIGINT, allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: true },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      cleanupState: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "pending",
      },
    },
    { tableName: "MessageAttachments", schema: "dbo", timestamps: true },
  );
