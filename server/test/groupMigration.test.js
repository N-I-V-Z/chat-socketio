const assert = require("node:assert/strict");
const test = require("node:test");
const migration = require("../migrations/20261217000001-add-group-conversations");

function createQueryInterface({ groupCount = 0 } = {}) {
  const calls = { operations: [], queries: [] };
  const queryInterface = {
    calls,
    sequelize: {
      async transaction(callback) {
        return callback({ id: "group-migration-transaction" });
      },
      literal(sql) {
        return { val: sql };
      },
      async query(sql, options = {}) {
        calls.queries.push({ sql, options });
        if (sql.includes("[groupCount]")) return [{ groupCount }];
        return [];
      },
    },
    async tableExists(table) {
      return [
        "Conversations",
        "ConversationParticipants",
        "Message",
        "Users",
        "Groups",
      ].includes(table);
    },
    async addColumn(table, column, definition, options) {
      calls.operations.push({
        name: "addColumn",
        table,
        column,
        definition,
        options,
      });
    },
    async createTable(table, definition, options) {
      calls.operations.push({
        name: "createTable",
        table,
        definition,
        options,
      });
    },
    async addConstraint(table, options) {
      calls.operations.push({ name: "addConstraint", table, options });
    },
    async addIndex(table, fields, options) {
      calls.operations.push({ name: "addIndex", table, fields, options });
    },
    async removeConstraint(table, name, options) {
      calls.operations.push({ name: "removeConstraint", table, name, options });
    },
    async removeIndex(table, name, options) {
      calls.operations.push({ name: "removeIndex", table, name, options });
    },
    async removeColumn(table, column, options) {
      calls.operations.push({ name: "removeColumn", table, column, options });
    },
    async dropTable(table, options) {
      calls.operations.push({ name: "dropTable", table, options });
    },
  };
  return queryInterface;
}

test("group migration marks existing conversations direct and preserves messages", async () => {
  const queryInterface = createQueryInterface();

  await migration.up(queryInterface);

  const kind = queryInterface.calls.operations.find(
    (operation) =>
      operation.name === "addColumn" && operation.column === "conversationKind",
  );
  assert.equal(kind.table, "Conversations");
  assert.equal(kind.definition.allowNull, false);
  assert.equal(kind.definition.defaultValue, "direct");
  assert.deepEqual(
    queryInterface.calls.operations
      .filter((operation) => operation.name === "createTable")
      .map((operation) => operation.table),
    ["Groups", "GroupMembers", "GroupInvitations"],
  );
  assert.ok(
    !queryInterface.calls.operations.some(
      (operation) =>
        operation.table === "Message" ||
        (operation.table === "ConversationParticipants" &&
          operation.name === "dropTable"),
    ),
  );
});

test("group migration constrains membership roles and invitation status", async () => {
  const queryInterface = createQueryInterface();

  await migration.up(queryInterface);

  const constraints = queryInterface.calls.operations
    .filter((operation) => operation.name === "addConstraint")
    .map(({ options }) => options);
  assert.ok(
    constraints.some(
      ({ name, where }) =>
        name === "CK_GroupMembers_Role" &&
        where.val &&
        ["owner", "admin", "member"].every((role) => where.val.includes(role)),
    ),
  );
  assert.ok(
    constraints.some(
      ({ name, where }) =>
        name === "CK_GroupInvitations_Valid" &&
        where.val &&
        ["pending", "accepted", "declined", "cancelled"].every((status) =>
          where.val.includes(status),
        ),
    ),
  );
  assert.ok(
    queryInterface.calls.queries.some(
      ({ sql }) =>
        sql.includes("UX_GroupMembers_Active") &&
        sql.includes("WHERE [leftAt] IS NULL"),
    ),
  );
  assert.ok(
    queryInterface.calls.queries.some(
      ({ sql }) =>
        sql.includes("UX_GroupInvitations_Pending") &&
        sql.includes("WHERE [status] = 'pending'"),
    ),
  );
});

test("group migration refuses rollback after groups have been created", async () => {
  const queryInterface = createQueryInterface({ groupCount: 1 });

  await assert.rejects(migration.down(queryInterface), {
    code: "GROUP_MIGRATION_HAS_DATA",
  });
  assert.equal(queryInterface.calls.operations.length, 0);
});
