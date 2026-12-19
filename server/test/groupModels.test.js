const assert = require("node:assert/strict");
const test = require("node:test");
const { Sequelize } = require("sequelize");
const initModels = require("../models/init-models");

test("group models expose conversation, owner, invitation, and membership relations", () => {
  const sequelize = new Sequelize("database", "user", "password", {
    dialect: "mssql",
    logging: false,
  });
  try {
    const models = initModels(sequelize);

    assert.ok(models.Group);
    assert.ok(models.GroupMember);
    assert.ok(models.GroupInvitation);
    assert.equal(
      models.Conversation.rawAttributes.conversationKind.defaultValue,
      "direct",
    );
    assert.ok(models.Group.associations.Conversation);
    assert.ok(models.Group.associations.Owner);
    assert.ok(models.Group.associations.Members);
    assert.ok(models.GroupMember.associations.Group);
    assert.ok(models.GroupInvitation.associations.Group);
  } finally {
    sequelize.close();
  }
});
