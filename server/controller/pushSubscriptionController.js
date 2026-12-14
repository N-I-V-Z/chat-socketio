const asyncHandler = require("../middleware/asyncHandler");
const { success } = require("../utils/apiResponse");
const pushSubscriptions = require("../services/pushSubscriptionService");
const authService = require("../services/authService");

const config = asyncHandler(async (_req, res) => {
  success(res, {
    publicKey: process.env.VAPID_PUBLIC_KEY || null,
    available: Boolean(
      process.env.VAPID_PUBLIC_KEY &&
      process.env.VAPID_PRIVATE_KEY &&
      process.env.VAPID_SUBJECT,
    ),
  });
});
const current = asyncHandler(async (req, res) => {
  const enabled = await pushSubscriptions.isEnabled(
    req.auth.userId,
    req.body?.endpoint,
  );
  success(res, { enabled });
});
const register = asyncHandler(async (req, res) => {
  const result = await pushSubscriptions.register(
    req.auth.userId,
    req.body,
    req.cookies?.[authService.REFRESH_COOKIE],
  );
  success(res, result, 201);
});
const revoke = asyncHandler(async (req, res) => {
  const result = await pushSubscriptions.revoke(
    req.auth.userId,
    req.body?.endpoint,
  );
  success(res, result);
});
module.exports = { config, current, register, revoke };
