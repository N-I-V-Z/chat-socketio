const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "../..");

test("deployment uses immutable images, pinned SSH host and rollback", () => {
  const workflow = fs.readFileSync(
    path.join(root, ".github/workflows/deploy.yml"),
    "utf8",
  );
  const script = fs.readFileSync(
    path.join(root, "scripts/deploy-vps.sh"),
    "utf8",
  );

  assert.match(workflow, /github\.sha/);
  assert.doesNotMatch(
    workflow,
    /:latest|StrictHostKeyChecking=no|\.docker-auth/,
  );
  assert.match(workflow, /VPS_KNOWN_HOSTS/);
  assert.match(workflow, /StrictHostKeyChecking=yes/);
  assert.match(workflow, /concurrency:/);
  assert.match(workflow, /environment: production/);
  assert.match(workflow, /secrets\.REACT_APP_API_ROOT/);
  assert.match(workflow, /secrets\.CLIENT_URL/);
  assert.match(script, /\$\{api_root\}\/readyz/);
  assert.match(script, /rollback/);
  assert.match(script, /docker compose/);
  assert.match(script, /--pull never/);
  assert.doesNotMatch(script, /StrictHostKeyChecking=no|:latest/);
});
