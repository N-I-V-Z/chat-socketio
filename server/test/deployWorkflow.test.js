const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "../..");

test("deployment keeps existing VPS SSH method and rolls back immutable images", () => {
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
    /:latest|\.docker-auth|VPS_SSH_PRIVATE_KEY|VPS_KNOWN_HOSTS/,
  );
  assert.match(workflow, /StrictHostKeyChecking=no/);
  assert.match(workflow, /PubkeyAuthentication=no/);
  assert.match(workflow, /PasswordAuthentication=no/);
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
