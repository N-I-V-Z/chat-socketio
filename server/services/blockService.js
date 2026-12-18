const { Op } = require("sequelize");
const db = require("../models");
const httpError = require("../utils/httpError");

function ids(blockerId, blockedId) {
  const a = Number(blockerId);
  const b = Number(blockedId);
  if (
    !Number.isSafeInteger(a) ||
    a < 1 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    a === b
  )
    throw httpError(400, "INVALID_BLOCK", "Choose another user");
  return { blockerId: a, blockedId: b };
}

async function block(blockerId, blockedId) {
  const pair = ids(blockerId, blockedId);
  const target = await db.Users.findByPk(pair.blockedId, {
    attributes: ["userId"],
  });
  if (!target) throw httpError(404, "USER_NOT_FOUND", "User not found");
  await db.sequelize.transaction(
    {
      isolationLevel: db.Sequelize.Transaction.ISOLATION_LEVELS.SERIALIZABLE,
    },
    async (transaction) => {
      await db.UserBlock.findOrCreate({
        where: pair,
        defaults: pair,
        transaction,
      });
      await db.Friendship.destroy({
        where: {
          lowerUserId: Math.min(pair.blockerId, pair.blockedId),
          higherUserId: Math.max(pair.blockerId, pair.blockedId),
        },
        transaction,
      });
    },
  );
  return { blockedUserId: pair.blockedId };
}

async function unblock(blockerId, blockedId) {
  const pair = ids(blockerId, blockedId);
  await db.UserBlock.destroy({ where: pair });
  return { blockedUserId: pair.blockedId };
}

async function isBlockedEitherWay(first, second, transaction) {
  if (Number(first) === Number(second)) return false;
  const forward = ids(first, second);
  return Boolean(
    await db.UserBlock.findOne({
      attributes: ["blockerId"],
      where: {
        [Op.or]: [
          forward,
          { blockerId: forward.blockedId, blockedId: forward.blockerId },
        ],
      },
      ...(transaction ? { transaction } : {}),
    }),
  );
}

async function list(blockerId) {
  const id = Number(blockerId);
  const rows = await db.UserBlock.findAll({
    attributes: ["blockedId"],
    where: { blockerId: id },
    order: [["createdAt", "DESC"]],
  });
  const userIds = rows.map((row) => Number(row.blockedId));
  if (!userIds.length) return [];
  const users = await db.Users.findAll({
    attributes: ["userId", "userName"],
    where: { userId: userIds },
  });
  const byId = new Map(users.map((user) => [Number(user.userId), user]));
  return userIds
    .filter((userId) => byId.has(userId))
    .map((userId) => ({
      userId,
      userName: byId.get(userId).userName,
    }));
}

module.exports = { block, unblock, isBlockedEitherWay, list };
