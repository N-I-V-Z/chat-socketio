const asyncHandler = require("../middleware/asyncHandler");
const groups = require("../services/groupService");
const rateLimiter = require("../services/rateLimiter");
const { success } = require("../utils/apiResponse");

async function limit(userId, operation, count) {
  const allowed = await rateLimiter.allow(
    `groups:${operation}:${Number(userId)}`,
    count,
    60,
    "groups",
  );
  if (!allowed) {
    const error = new Error("Too many requests");
    error.statusCode = 429;
    error.code = "RATE_LIMITED";
    throw error;
  }
}

function emit(req, userIds, event = "groupChanged") {
  const io = req.app.get("io");
  for (const userId of new Set((userIds || []).map(Number)))
    io?.to(`user:${userId}`).emit(event, {});
}

exports.list = asyncHandler(async (req, res) =>
  success(res, await groups.listGroups(req.auth.userId)),
);

exports.get = asyncHandler(async (req, res) =>
  success(res, await groups.getGroup(req.params.groupId, req.auth.userId)),
);

exports.listMine = asyncHandler(async (req, res) =>
  success(res, await groups.listMyInvitations(req.auth.userId)),
);

exports.listInvitations = asyncHandler(async (req, res) =>
  success(
    res,
    await groups.listGroupInvitations(req.params.groupId, req.auth.userId),
  ),
);

exports.create = asyncHandler(async (req, res) => {
  await limit(req.auth.userId, "create", 5);
  const result = await groups.createGroup(req.auth.userId, req.validated.body);
  emit(req, [req.auth.userId, ...result.invitations]);
  success(res, result, 201);
});

exports.invite = asyncHandler(async (req, res) => {
  await limit(req.auth.userId, "invite", 20);
  const result = await groups.invite(
    req.params.groupId,
    req.auth.userId,
    req.validated.body.userId,
  );
  emit(req, [req.auth.userId, result.inviteeId]);
  success(res, result, 201);
});

exports.accept = asyncHandler(async (req, res) => {
  const result = await groups.respond(
    req.auth.userId,
    req.params.invitationId,
    "accept",
  );
  emit(req, result.otherUserIds);
  success(res, result);
});

exports.decline = asyncHandler(async (req, res) => {
  const result = await groups.respond(
    req.auth.userId,
    req.params.invitationId,
    "decline",
  );
  emit(req, result.otherUserIds);
  success(res, result);
});

exports.cancel = asyncHandler(async (req, res) => {
  const result = await groups.cancelInvitation(
    req.auth.userId,
    req.params.invitationId,
  );
  emit(req, [req.auth.userId]);
  success(res, result);
});

exports.removeMember = asyncHandler(async (req, res) => {
  const result = await groups.removeMember(
    req.params.groupId,
    req.auth.userId,
    req.params.userId,
  );
  emit(req, result.otherUserIds);
  success(res, result);
});

exports.setMemberRole = asyncHandler(async (req, res) => {
  const result = await groups.setMemberRole(
    req.params.groupId,
    req.auth.userId,
    req.params.userId,
    req.validated.body.role,
  );
  emit(req, result.otherUserIds);
  success(res, result);
});

exports.transferOwner = asyncHandler(async (req, res) => {
  const result = await groups.transferOwner(
    req.params.groupId,
    req.auth.userId,
    req.validated.body.userId,
  );
  emit(req, result.otherUserIds);
  success(res, result);
});

exports.leave = asyncHandler(async (req, res) => {
  const result = await groups.leave(req.params.groupId, req.auth.userId);
  emit(req, result.otherUserIds);
  success(res, result);
});
