const { QueryTypes } = require("sequelize");
const db = require("../models");
const httpError = require("../utils/httpError");

async function acquireGroupMessageOrderLock(groupId, transaction) {
  const rows = await db.sequelize.query(
    "DECLARE @result int; EXEC @result = sp_getapplock @Resource = :resource, @LockMode = N'Exclusive', @LockOwner = N'Transaction', @LockTimeout = 5000; SELECT @result AS lockResult",
    {
      replacements: { resource: `chat-group-message-order:${Number(groupId)}` },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  const lockResult = Number(rows[0]?.lockResult);
  if (!Number.isSafeInteger(lockResult) || lockResult < 0)
    throw httpError(409, "GROUP_BUSY", "Group is busy; try again");
}

module.exports = { acquireGroupMessageOrderLock };
