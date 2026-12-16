function booleanSetting(env, name, fallback) {
  if (env[name] === undefined || env[name] === "") return fallback;
  if (env[name] === "true") return true;
  if (env[name] === "false") return false;
  throw new Error(`${name} must be true or false`);
}

function validateProductionConfig(env) {
  const production = env.NODE_ENV === "production";
  const cookieSecure = booleanSetting(env, "COOKIE_SECURE", production);
  const dbEncrypt = booleanSetting(env, "DB_ENCRYPT", production);
  const dbTrustServerCertificate = booleanSetting(
    env,
    "DB_TRUST_SERVER_CERTIFICATE",
    true,
  );
  if (production && !cookieSecure)
    throw new Error("COOKIE_SECURE must be true in production");
  if (production && !dbEncrypt)
    throw new Error("DB_ENCRYPT must be true in production");
  return { cookieSecure, dbEncrypt, dbTrustServerCertificate };
}

module.exports = { validateProductionConfig };
