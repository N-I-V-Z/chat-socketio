const { rateLimit } = require("express-rate-limit");
const { failure } = require("../utils/apiResponse");
const { verifyAccessToken } = require("../services/authService");

function createApiRateLimiter({ limit = 120, windowMs = 60 * 1000 } = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      if (req.auth?.userId) return `user:${Number(req.auth.userId)}`;
      const token = (req.get("authorization") || "").match(
        /^Bearer ([^\s]+)$/,
      )?.[1];
      if (token) {
        try {
          return `user:${Number(verifyAccessToken(token).userId)}`;
        } catch {
          // Authentication middleware returns the appropriate error.
        }
      }
      return req.ip;
    },
    handler: (_req, res) =>
      failure(res, 429, "RATE_LIMITED", "Too many requests"),
  });
}

const apiRateLimiter = createApiRateLimiter();
module.exports = apiRateLimiter;
module.exports.create = createApiRateLimiter;
