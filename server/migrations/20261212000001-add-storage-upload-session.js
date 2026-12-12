"use strict";

const { DataTypes } = require("sequelize");

const columns = {
  storageSessionId: { type: DataTypes.UUID, allowNull: true },
  storageSource: { type: DataTypes.STRING(10), allowNull: true },
  storageSizeBytes: { type: DataTypes.BIGINT, allowNull: true },
  storageRetryAt: { type: DataTypes.DATE, allowNull: true },
};

module.exports = {
  async up(queryInterface) {
    for (const [name, definition] of Object.entries(columns))
      await queryInterface.addColumn("AttachmentUploads", name, definition);
  },
  async down(queryInterface) {
    for (const name of Object.keys(columns).reverse())
      await queryInterface.removeColumn("AttachmentUploads", name);
  },
};
