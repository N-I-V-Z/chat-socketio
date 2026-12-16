const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const workflowDir = path.resolve(__dirname, "../../.github/workflows");

test("pull requests validate all workspaces without deployment credentials", () => {
  const validate = fs.readFileSync(
    path.join(workflowDir, "validate.yml"),
    "utf8",
  );
  const deploy = fs.readFileSync(path.join(workflowDir, "deploy.yml"), "utf8");

  assert.match(validate, /^on:\s*\n\s*pull_request:/m);
  assert.match(validate, /npm ci --prefix server/);
  assert.match(validate, /npm ci --prefix client/);
  assert.match(validate, /npm ci(?:\s|$)/m);
  assert.match(validate, /npm run validate/);
  assert.doesNotMatch(validate, /secrets\.(?:VPS_|DOCKER_|SSH_)/);
  assert.doesNotMatch(validate, /docker (?:push|login)|ssh |scp /);
  assert.doesNotMatch(deploy, /^\s*pull_request:/m);
  assert.match(deploy, /branches:\s*\["main"\]/);
});
