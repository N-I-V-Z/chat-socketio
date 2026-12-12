module.exports = (sequelize, DataTypes) =>
  sequelize.define(
    "AttachmentUpload",
    {
      uploadId: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
      conversationId: { type: DataTypes.INTEGER, allowNull: false },
      uploaderId: { type: DataTypes.INTEGER, allowNull: false },
      originalName: { type: DataTypes.STRING(255), allowNull: false },
      contentType: { type: DataTypes.STRING(100), allowNull: false },
      sizeBytes: { type: DataTypes.BIGINT, allowNull: false },
      reservedBytes: { type: DataTypes.BIGINT, allowNull: false },
      nextOffset: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 },
      status: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: "receiving",
      },
      attachmentId: { type: DataTypes.UUID, allowNull: true },
      storageSessionId: { type: DataTypes.UUID, allowNull: true },
      storageSource: { type: DataTypes.STRING(10), allowNull: true },
      storageSizeBytes: { type: DataTypes.BIGINT, allowNull: true },
      storageRetryAt: { type: DataTypes.DATE, allowNull: true },
      errorCode: { type: DataTypes.STRING(80), allowNull: true },
      cancelRequested: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
    },
    { tableName: "AttachmentUploads", schema: "dbo", timestamps: true },
  );
