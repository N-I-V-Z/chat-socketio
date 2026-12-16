const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const bash =
  process.platform === "win32"
    ? "C:\\Program Files\\Git\\bin\\bash.exe"
    : "bash";
const script = path.resolve(__dirname, "../../scripts/deploy-vps.sh");

function unixPath(value) {
  if (process.platform !== "win32") return value;
  const result = spawnSync(bash, ["-c", 'cygpath -u "$WIN_PATH"'], {
    env: { ...process.env, WIN_PATH: value },
    encoding: "utf8",
  });
  assert.equal(result.status, 0);
  return result.stdout.trim();
}

test(
  "failed readiness restores the exact prior container images",
  {
    skip: process.platform === "win32" && !fs.existsSync(bash),
  },
  () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "chat-deploy-test-"));
    try {
      const appDir = path.join(root, "app");
      const binDir = path.join(root, "bin");
      const log = path.join(root, "docker.log");
      fs.mkdirSync(appDir);
      fs.mkdirSync(binDir);
      fs.writeFileSync(
        path.join(appDir, "docker-compose.yml"),
        "services: {}\n",
      );
      fs.writeFileSync(log, "");
      fs.writeFileSync(
        path.join(binDir, "docker"),
        `#!/usr/bin/env bash
if [[ "$1" == "--config" ]]; then shift 2; fi
if [[ "$1" == "compose" ]]; then
  shift
  override=''
  while [[ "$1" == "-f" ]]; do override="$2"; shift 2; done
  if [[ "$1" == "ps" ]]; then
    [[ "\${@: -1}" == "server" ]] && echo server-id || echo client-id
  elif [[ "$1" == "up" ]]; then
    cat "$override" >> "$DEPLOY_LOG"
  fi
elif [[ "$1" == "inspect" ]]; then
  if [[ "$3" == "{{.Image}}" ]]; then
    [[ "$4" == "server-id" ]] && echo sha256:serverold || echo sha256:clientold
  else
    [[ "$4" == "server-id" ]] && echo server:latest || echo client:latest
  fi
elif [[ "$1" == "tag" ]]; then
  echo "tag $2 $3" >> "$DEPLOY_LOG"
elif [[ "$1" == "login" ]]; then
  cat >/dev/null
fi
`,
      );
      fs.writeFileSync(
        path.join(binDir, "curl"),
        '#!/usr/bin/env bash\necho "$*" >> "$DEPLOY_LOG"\nexit 1\n',
      );
      fs.writeFileSync(
        path.join(binDir, "sleep"),
        "#!/usr/bin/env bash\nexit 0\n",
      );
      for (const name of ["docker", "curl", "sleep"])
        fs.chmodSync(path.join(binDir, name), 0o755);

      const tag = "a".repeat(40);
      const result = spawnSync(
        bash,
        [
          "-c",
          'export PATH="$FAKE_BIN:$PATH"; bash "$DEPLOY_SCRIPT" "$DEPLOY_TAG" nivz0911 https://api.example.test https://chat.example.test',
        ],
        {
          input: "test-password\n",
          env: {
            ...process.env,
            FAKE_BIN: unixPath(binDir),
            CHAT_DEPLOY_APP_DIR: unixPath(appDir),
            DEPLOY_SCRIPT: unixPath(script),
            DEPLOY_TAG: tag,
            DEPLOY_LOG: unixPath(log),
          },
          encoding: "utf8",
        },
      );
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /restoring previous images/);
      const operations = fs.readFileSync(log, "utf8");
      assert.match(operations, /tag sha256:serverold chat-rollback-server:/);
      assert.match(operations, /tag sha256:clientold chat-rollback-client:/);
      assert.match(operations, new RegExp(`chat-socketio-server:${tag}`));
      assert.match(operations, /image: chat-rollback-server:/);
      assert.match(operations, /image: chat-rollback-client:/);
      assert.match(operations, /https:\/\/api\.example\.test\/readyz/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);
