const asyncHandler = require("../middleware/asyncHandler");
const { success } = require("../utils/apiResponse");
const pushSubscriptions = require("../services/pushSubscriptionService");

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
    req.query.endpoint,
  );
  success(res, { enabled });
});
const register = asyncHandler(async (req, res) => {
  const result = await pushSubscriptions.register(req.auth.userId, req.body);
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
