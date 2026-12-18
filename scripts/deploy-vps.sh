#!/usr/bin/env bash
set -euo pipefail

tag="${1:?Commit SHA is required}"
docker_user="${2:?Docker Hub username is required}"
api_root="${3:?Public API origin is required}"
client_root="${4:?Public client origin is required}"
[[ "$tag" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid image tag' >&2; exit 2; }
[[ "$docker_user" =~ ^[a-zA-Z0-9_-]+$ ]] || { echo 'Invalid Docker Hub username' >&2; exit 2; }
[[ "$api_root" =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?$ ]] || { echo 'Invalid API origin' >&2; exit 2; }
[[ "$client_root" =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?$ ]] || { echo 'Invalid client origin' >&2; exit 2; }

cd "${CHAT_DEPLOY_APP_DIR:-$HOME/apps/chat-app}"
compose_file="$PWD/docker-compose.yml"
[[ -f "$compose_file" ]] || { echo 'VPS Compose file is missing' >&2; exit 2; }

scratch="$(mktemp -d)"
rollback_needed=0
previous_server=''
previous_client=''

write_override() {
  local server_image="$1" client_image="$2"
  cat > "$scratch/images.yml" <<EOF
services:
  server:
    image: $server_image
  client:
    image: $client_image
EOF
}

compose() {
  docker compose -f "$compose_file" -f "$scratch/images.yml" "$@"
}

cleanup() {
  local exit_status=$?
  local rollback_failed=0
  if [[ "$rollback_needed" == 1 ]]; then
    echo 'Readiness failed; restoring previous images' >&2
    write_override "$previous_server" "$previous_client"
    if ! compose up -d --no-deps --pull never server client; then
      echo 'Rollback failed; inspect the VPS immediately' >&2
      rollback_failed=1
    fi
  fi
  if [[ "$rollback_failed" == 0 && "$rollback_needed" == 0 ]]; then
    prune_old_images
  elif [[ "$rollback_failed" == 0 && -n "$previous_server" && -n "$previous_client" ]]; then
    docker image rm "$previous_server" "$previous_client" >/dev/null 2>&1 || true
  fi
  rm -rf -- "$scratch"
  exit "$exit_status"
}

# Keep the deployed image plus the two most recently created SHA-tagged images
# for each application repository. Never remove an image used by a container.
prune_repository() {
  local repository="$1" current_tag="$2"
  local retained=0 tag image
  while IFS=' ' read -r tag image; do
    [[ -n "$tag" && "$tag" != "$current_tag" ]] || continue
    if (( retained < 2 )); then
      retained=$((retained + 1))
      continue
    fi
    if docker ps -a --filter "ancestor=$image" -q | grep -q .; then
      echo "Keeping in-use image $image"
      continue
    fi
    docker image rm "$image" >/dev/null 2>&1 || true
  done < <(docker image ls "$repository" --format '{{.Tag}} {{.ID}}' | awk '$1 ~ /^[0-9a-f]{40}$/')
}

prune_old_images() {
  prune_repository nivz0911/chat-socketio-server "${tag}"
  prune_repository nivz0911/chat-socketio-client "${tag}"
}
trap cleanup EXIT

server_container="$(docker compose -f "$compose_file" ps -q server)"
client_container="$(docker compose -f "$compose_file" ps -q client)"
[[ -n "$server_container" && -n "$client_container" ]] || {
  echo 'Both existing application containers are required for rollback' >&2
  exit 2
}
server_image_id="$(docker inspect --format '{{.Image}}' "$server_container")"
client_image_id="$(docker inspect --format '{{.Image}}' "$client_container")"
[[ -n "$server_image_id" && -n "$client_image_id" ]] || exit 2
previous_server="chat-rollback-server:${tag:0:12}"
previous_client="chat-rollback-client:${tag:0:12}"
docker tag "$server_image_id" "$previous_server"
docker tag "$client_image_id" "$previous_client"

IFS= read -r docker_password
printf '%s' "$docker_password" | docker --config "$scratch/docker" login -u "$docker_user" --password-stdin
unset docker_password
docker --config "$scratch/docker" pull "nivz0911/chat-socketio-server:$tag"
docker --config "$scratch/docker" pull "nivz0911/chat-socketio-client:$tag"

write_override "nivz0911/chat-socketio-server:$tag" "nivz0911/chat-socketio-client:$tag"
compose config --quiet
rollback_needed=1
compose up -d --no-deps --pull never server client

for attempt in {1..20}; do
  if curl --fail --silent --show-error --max-time 3 "${api_root}/readyz" >/dev/null \
    && curl --fail --silent --show-error --max-time 3 "${client_root}/" >/dev/null; then
    rollback_needed=0
    echo "Deployment $tag is ready"
    exit 0
  fi
  sleep 5
done
echo 'Deployment did not become ready within 100 seconds' >&2
exit 1
