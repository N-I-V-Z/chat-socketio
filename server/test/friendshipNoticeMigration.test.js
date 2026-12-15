const assert = require("node:assert/strict");
const test = require("node:test");
const migration = require("../migrations/20261215000002-add-friendship-notice-state");

test("notice migration marks existing accepted friendships as seen", async () => {
  const calls = [];
  const transaction = { id: "migration" };
  const queryInterface = {
    sequelize: {
      transaction: async (run) => run(transaction),
      query: async (sql, options) => {
        calls.push({ sql, options });
      },
    },
    addColumn: async (table, name, definition, options) => {
      assert.equal(table, "Friendships");
      assert.equal(definition.allowNull, true);
      assert.equal(options.transaction, transaction);
      calls.push({ name });
    },
  };
  await migration.up(queryInterface);
  assert.deepEqual(
    calls.slice(0, 3).map(({ name }) => name),
    ["acceptedAt", "invitationReadAt", "acceptanceReadAt"],
  );
  assert.match(
    calls[3].sql,
    /\[acceptedAt\] = \[updatedAt\], \[acceptanceReadAt\] = \[updatedAt\]/,
  );
  assert.match(calls[3].sql, /WHERE \[status\] = 'accepted'/);
  assert.equal(calls[3].options.transaction, transaction);
});
