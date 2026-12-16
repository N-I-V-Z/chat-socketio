require("dotenv").config({
  path: require("node:path").resolve(__dirname, "../../.env"),
});

const { validateProductionConfig } = require("./runtimeConfig");
const runtimeConfig = validateProductionConfig(process.env);

const databaseConfig = {
  username: process.env.DB_USER || "sa",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "ChatDb",
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 1433),
  dialect: "mssql",
  dialectOptions: {
    options: {
      encrypt: runtimeConfig.dbEncrypt,
      trustServerCertificate: runtimeConfig.dbTrustServerCertificate,
    },
  },
};

module.exports = {
  development: databaseConfig,
  test: databaseConfig,
  production: databaseConfig,
};
