const { UniqueConstraintError } = require("sequelize");
const authService = require("../services/authService");
const asyncHandler = require("../middleware/asyncHandler");
const { parse: parseCookie } = require("cookie");
const { success } = require("../utils/apiResponse");
const httpError = require("../utils/httpError");
const auditLogService = require("../services/auditLogService");
const pushSubscriptions = require("../services/pushSubscriptionService");

function validateCredentials(userName, password, isRegistration) {
  if (
    typeof userName !== "string" ||
    !userName.trim() ||
    userName.trim().length > 255 ||
    typeof password !== "string" ||
    !password ||
    Buffer.byteLength(password, "utf8") > 1024
  ) {
    throw httpError(400, "INVALID_CREDENTIALS", "Invalid username or password");
  }

  if (
    isRegistration &&
    (password.length < 8 || Buffer.byteLength(password, "utf8") > 72)
  ) {
    throw httpError(
      400,
      "INVALID_PASSWORD",
      "Password must be at least 8 characters and no more than 72 bytes",
    );
  }

  return { userName: userName.trim(), password };
}

const login = asyncHandler(async (req, res) => {
  const { userName, password } = validateCredentials(
    req.body?.userName,
    req.body?.password,
    false,
  );
  const user = await authService.authenticate(userName, password);

  if (!user) {
    await auditLogService.recordEvent({
      eventType: auditLogService.EVENT_TYPES.LOGIN_FAILED,
      actorUserName: userName,
      outcome: "failure",
    });
    throw httpError(401, "INVALID_CREDENTIALS", "Invalid username or password");
  }

  await auditLogService.recordEvent({
    eventType: auditLogService.EVENT_TYPES.LOGIN_SUCCEEDED,
    actorUserId: user.userId,
    actorUserName: user.userName,
    outcome: "success",
  });
  const session = await authService.createRefreshSession(user.userId, res);
  success(res, session, 200, "Đăng nhập thành công");
});

const register = asyncHandler(async (req, res) => {
  const { userName, password } = validateCredentials(
    req.body?.userName,
    req.body?.password,
    true,
  );

  try {
    const user = await authService.register(userName, password);
    success(res, user, 201, "Đăng kí thành công");
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw httpError(409, "USERNAME_TAKEN", "Tài khoản đã tồn tại");
    }
    throw error;
  }
});

const refresh = asyncHandler(async (req, res) => {
  try {
    const session = await authService.refreshSession(
      parseCookie(req.headers.cookie || "")[authService.REFRESH_COOKIE],
      res,
    );
    success(res, session, 200, "Token refreshed");
  } catch (error) {
    if (error.statusCode === 401) {
      authService.clearRefreshCookie(res);
    }
    throw error;
  }
});

const logout = asyncHandler(async (req, res) => {
  const userId = await authService.revokeRefreshSession(
    parseCookie(req.headers.cookie || "")[authService.REFRESH_COOKIE],
    async (id, familyId) => {
      await pushSubscriptions.revokeSession(id, familyId);
      await pushSubscriptions.revokeIfPresent(id, req.body?.pushEndpoint);
    },
  );
  authService.clearRefreshCookie(res);
  await auditLogService.recordEvent({
    eventType: auditLogService.EVENT_TYPES.LOGOUT,
    actorUserId: userId,
    outcome: "success",
  });
  success(res, null, 200, "Đăng xuất thành công");
});

module.exports = {
  login,
  logout,
  refresh,
  register,
};
