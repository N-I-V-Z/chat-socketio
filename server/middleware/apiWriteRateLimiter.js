const { rateLimit } = require("express-rate-limit");
const { failure } = require("../utils/apiResponse");
const { verifyAccessToken } = require("../services/authService");

module.exports = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) =>
    !["POST", "PUT", "PATCH", "DELETE"].includes(req.method) ||
    req.originalUrl.startsWith("/api/v1/auth/") ||
    /^\/api\/v1\/attachment-uploads\/[0-9a-f-]+\/chunks(?:\?|$)/i.test(
      req.originalUrl,
    ),
  keyGenerator: (req) => {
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
