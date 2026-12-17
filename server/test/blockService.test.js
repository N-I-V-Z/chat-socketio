const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const blocks = require("../services/blockService");

test("a user cannot block themselves or an unknown account", async () => {
  await assert.rejects(blocks.block(7, 7), { code: "INVALID_BLOCK" });
  const original = db.Users.findByPk;
  try {
    db.Users.findByPk = async () => null;
    await assert.rejects(blocks.block(7, 9), { code: "USER_NOT_FOUND" });
  } finally {
    db.Users.findByPk = original;
  }
});

test("blocking removes any friendship in the same transaction and does not notify", async () => {
  const originals = {
    transaction: db.sequelize.transaction,
    findByPk: db.Users.findByPk,
    findOrCreate: db.UserBlock.findOrCreate,
    destroy: db.Friendship.destroy,
  };
  const transaction = { id: "block-transaction" };
  const calls = [];
  try {
    db.sequelize.transaction = async (_options, callback) =>
      callback(transaction);
    db.Users.findByPk = async () => ({ userId: 9 });
    db.UserBlock.findOrCreate = async (options) => {
      calls.push(["block", options]);
      return [{ blockerId: 7, blockedId: 9 }, true];
    };
    db.Friendship.destroy = async (options) => {
      calls.push(["friendship", options]);
      return 1;
    };
    assert.deepEqual(await blocks.block(7, 9), { blockedUserId: 9 });
    assert.equal(calls.length, 2);
    assert.equal(calls[0][1].transaction, transaction);
    assert.equal(calls[1][1].transaction, transaction);
    assert.deepEqual(calls[1][1].where, { lowerUserId: 7, higherUserId: 9 });
  } finally {
    db.sequelize.transaction = originals.transaction;
    db.Users.findByPk = originals.findByPk;
    db.UserBlock.findOrCreate = originals.findOrCreate;
    db.Friendship.destroy = originals.destroy;
  }
});

test("unblock is idempotent and does not recreate a friendship", async () => {
  const original = db.UserBlock.destroy;
  const create = db.Friendship.create;
  try {
    db.UserBlock.destroy = async () => 0;
    db.Friendship.create = async () =>
      assert.fail("must not recreate friendship");
    assert.deepEqual(await blocks.unblock(7, 9), { blockedUserId: 9 });
  } finally {
    db.UserBlock.destroy = original;
    db.Friendship.create = create;
  }
});

test("concurrent duplicate block requests keep one directional row", async () => {
  const originals = {
    transaction: db.sequelize.transaction,
    findByPk: db.Users.findByPk,
    findOrCreate: db.UserBlock.findOrCreate,
    destroy: db.Friendship.destroy,
  };
  const rows = new Set();
  try {
    db.sequelize.transaction = async (_options, callback) => callback({});
    db.Users.findByPk = async () => ({ userId: 9 });
    db.UserBlock.findOrCreate = async ({ where }) => {
      const key = `${where.blockerId}:${where.blockedId}`;
      const created = !rows.has(key);
      rows.add(key);
      return [where, created];
    };
    db.Friendship.destroy = async () => 0;
    const results = await Promise.all([blocks.block(7, 9), blocks.block(7, 9)]);
    assert.deepEqual(results, [{ blockedUserId: 9 }, { blockedUserId: 9 }]);
    assert.equal(rows.size, 1);
  } finally {
    db.sequelize.transaction = originals.transaction;
    db.Users.findByPk = originals.findByPk;
    db.UserBlock.findOrCreate = originals.findOrCreate;
    db.Friendship.destroy = originals.destroy;
  }
});

test("block migration has a unique directional pair and foreign keys", async () => {
  const migration = require("../migrations/20261216000001-add-user-blocks");
  const actions = [];
  const queryInterface = {
    sequelize: {
      transaction: async (callback) => callback({}),
      literal: (sql) => sql,
    },
    createTable: async (...args) => actions.push(["table", ...args]),
    addIndex: async (...args) => actions.push(["index", ...args]),
    addConstraint: async (...args) => actions.push(["constraint", ...args]),
  };
  await migration.up(queryInterface);
  const table = actions.find(([kind]) => kind === "table");
  assert.equal(table[1], "UserBlocks");
  assert.equal(table[2].blockerId.references.model, "Users");
  assert.equal(table[2].blockedId.references.model, "Users");
  assert.equal(table[2].blockerId.primaryKey, true);
  assert.equal(table[2].blockedId.primaryKey, true);
  assert.ok(
    actions.some(
      ([kind, , fields]) =>
        kind === "index" && fields.join(",") === "blockedId,blockerId",
    ),
  );
});
