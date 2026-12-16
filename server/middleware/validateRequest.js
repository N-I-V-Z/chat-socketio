const httpError = require("../utils/httpError");

function parseRequest(req, schemas, codes = {}) {
  const validated = {};
  for (const part of ["params", "query", "body"]) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] || {});
    if (!result.success) {
      const field = result.error.issues[0]?.path[0];
      const code = codes[field] || codes[part] || "INVALID_REQUEST";
      throw httpError(400, code, `Invalid ${String(field || part)}`);
    }
    validated[part] = result.data;
  }
  return validated;
}

function validateRequest(schemas, codes = {}) {
  return (req, res, next) => {
    try {
      req.validated = parseRequest(req, schemas, codes);
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = validateRequest;
module.exports.parseRequest = parseRequest;
