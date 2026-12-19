const db = require("../models");
const httpError = require("../utils/httpError");

function groupNotFound() {
  return httpError(404, "GROUP_NOT_FOUND", "Group not found");
}

async function requireActiveGroupMember(groupId, userId, transaction) {
  const parsedGroupId = Number(groupId);
  const parsedUserId = Number(userId);
  if (
    !Number.isSafeInteger(parsedGroupId) ||
    parsedGroupId < 1 ||
    !Number.isSafeInteger(parsedUserId) ||
    parsedUserId < 1
  ) {
    throw groupNotFound();
  }

  const membership = await db.GroupMember.findOne({
    where: { groupId: parsedGroupId, userId: parsedUserId, leftAt: null },
    ...(transaction ? { transaction } : {}),
  });
  if (!membership) throw groupNotFound();
  return membership;
}

module.exports = { requireActiveGroupMember };
