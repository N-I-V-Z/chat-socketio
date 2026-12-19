const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const groupAccess = require("../services/groupAccessService");

test("active group access is scoped to the member and transaction", async () => {
  const original = db.GroupMember.findOne;
  const transaction = { id: "test-transaction" };
  try {
    db.GroupMember.findOne = async (options) => {
      assert.deepEqual(options.where, { groupId: 12, userId: 7, leftAt: null });
      assert.equal(options.transaction, transaction);
      return { groupId: 12, userId: 7, role: "member" };
    };

    await assert.doesNotReject(
      groupAccess.requireActiveGroupMember(12, 7, transaction),
    );
  } finally {
    db.GroupMember.findOne = original;
  }
});

test("inactive and nonmembers receive the same not-found response", async () => {
  const original = db.GroupMember.findOne;
  try {
    db.GroupMember.findOne = async () => null;

    await assert.rejects(groupAccess.requireActiveGroupMember(12, 9), {
      statusCode: 404,
      code: "GROUP_NOT_FOUND",
    });
  } finally {
    db.GroupMember.findOne = original;
  }
});
