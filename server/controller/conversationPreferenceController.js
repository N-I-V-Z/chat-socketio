const asyncHandler = require("../middleware/asyncHandler");
const preferences = require("../services/conversationPreferenceService");
const { success } = require("../utils/apiResponse");

exports.get = asyncHandler(async (req, res) =>
  success(
    res,
    await preferences.getPreference(req.auth.userId, req.params.conversationId),
  ),
);

exports.set = asyncHandler(async (req, res) =>
  success(
    res,
    await preferences.setPreference(
      req.auth.userId,
      req.params.conversationId,
      req.body,
    ),
  ),
);
