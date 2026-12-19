const assert = require("node:assert/strict");
const test = require("node:test");
const migration = require("../migrations/20261219000001-add-group-invitation-notification");

function createQueryInterface() {
  const operations = [];
  return {
    operations,
    sequelize: {
      async transaction(callback) {
        return callback({ id: "notification-migration-transaction" });
      },
      literal(value) {
        return { val: value };
      },
    },
    async removeConstraint(table, name, options) {
      operations.push({
        name: "removeConstraint",
        table,
        constraint: name,
        options,
      });
    },
    async addConstraint(table, options) {
      operations.push({ name: "addConstraint", table, options });
    },
  };
}

test("notification migration adds group invitations to the type constraint", async () => {
  const queryInterface = createQueryInterface();

  await migration.up(queryInterface);

  const constraint = queryInterface.operations.find(
    ({ name }) => name === "addConstraint",
  );
  assert.equal(constraint.table, "Notifications");
  assert.equal(constraint.options.name, "CK_Notifications_Type");
  assert.match(constraint.options.where.val, /group_invitation/);
});

test("notification migration rollback restores the previous type constraint", async () => {
  const queryInterface = createQueryInterface();

  await migration.down(queryInterface);

  const constraint = queryInterface.operations.find(
    ({ name }) => name === "addConstraint",
  );
  assert.doesNotMatch(constraint.options.where.val, /group_invitation/);
});
