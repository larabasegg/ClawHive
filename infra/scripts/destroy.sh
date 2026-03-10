#!/usr/bin/env bash
# Tear down all ClawGate AWS resources
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TF_DIR="$SCRIPT_DIR/../terraform"

RED='\033[0;31m'; YELLOW='\033[1;33m'; GREEN='\033[0;32m'; NC='\033[0m'
info()  { echo -e "${GREEN}[INFO]${NC} $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }

echo -e "${RED}WARNING: This will destroy ALL ClawGate AWS resources.${NC}"
echo "This includes: VPC, ECS, RDS (database + data), EFS, ECR, Secrets Manager, API Gateway."
echo ""
read -p "Type 'destroy' to confirm: " CONFIRM

if [ "$CONFIRM" != "destroy" ]; then
  echo "Aborted."
  exit 0
fi

cd "$TF_DIR"

# Disable deletion protection on RDS so terraform destroy can proceed
info "Disabling RDS deletion protection..."
terraform apply -auto-approve \
  -var="rds_deletion_protection=false" \
  -target=aws_db_instance.main 2>/dev/null || true

info "Destroying all resources..."
terraform destroy -auto-approve

info "All resources destroyed."
