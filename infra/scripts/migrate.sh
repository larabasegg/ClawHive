#!/usr/bin/env bash
# Run database migrations via ECS Exec on the running router container
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TF_DIR="$SCRIPT_DIR/../terraform"

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
info() { echo -e "${GREEN}[INFO]${NC} $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*" >&2; exit 1; }

cd "$TF_DIR"
CLUSTER=$(terraform output -raw ecs_cluster_name)
SERVICE=$(terraform output -raw ecs_service_name)

info "Finding running task..."
TASK_ARN=$(aws ecs list-tasks \
  --cluster "$CLUSTER" \
  --service-name "$SERVICE" \
  --desired-status RUNNING \
  --query 'taskArns[0]' \
  --output text)

if [ -z "$TASK_ARN" ] || [ "$TASK_ARN" = "None" ]; then
  error "No running task found. Is the service healthy?"
fi

info "Running migrations on task: $TASK_ARN"

MIGRATE_OUTPUT=$(aws ecs execute-command \
  --cluster "$CLUSTER" \
  --task "$TASK_ARN" \
  --container "router" \
  --interactive \
  --command "sh -c 'npx tsx scripts/migrate.ts && echo __MIGRATE_OK__'" 2>&1) || true

if echo "$MIGRATE_OUTPUT" | grep -q "__MIGRATE_OK__"; then
  info "Migrations completed successfully."
else
  echo "$MIGRATE_OUTPUT"
  error "Migration failed — the command did not complete successfully inside the container."
fi
