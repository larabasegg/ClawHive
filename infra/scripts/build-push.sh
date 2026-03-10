#!/usr/bin/env bash
# Build all Docker images and push to ECR
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TF_DIR="$SCRIPT_DIR/../terraform"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

GREEN='\033[0;32m'; NC='\033[0m'
info() { echo -e "${GREEN}[INFO]${NC} $*"; }

cd "$TF_DIR"
ROUTER_REPO=$(terraform output -raw ecr_repo_router)
OPENCLAW_REPO=$(terraform output -raw ecr_repo_openclaw)
SANDBOX_REPO=$(terraform output -raw ecr_repo_sandbox)
SANDBOX_BROWSER_REPO=$(terraform output -raw ecr_repo_sandbox_browser)
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
REGION=$(aws configure get region || echo "eu-west-1")

info "Authenticating Docker with ECR..."
aws ecr get-login-password --region "$REGION" \
  | docker login --username AWS --password-stdin "${ACCOUNT_ID}.dkr.ecr.${REGION}.amazonaws.com"

cd "$PROJECT_ROOT"

PLATFORM="linux/amd64"

info "Building Router image (${PLATFORM})..."
docker build --platform "${PLATFORM}" -t "${ROUTER_REPO}:latest" -f Dockerfile .

info "Building OpenClaw image (${PLATFORM})..."
docker build --platform "${PLATFORM}" -t "${OPENCLAW_REPO}:latest" -f Dockerfile.openclaw .

info "Building Sandbox image (${PLATFORM})..."
docker build --platform "${PLATFORM}" -t "${SANDBOX_REPO}:latest" -f Dockerfile.sandbox .

info "Building Sandbox Browser image (${PLATFORM})..."
docker build --platform "${PLATFORM}" -t "${SANDBOX_BROWSER_REPO}:latest" -f Dockerfile.sandbox-browser .

info "Pushing Router image..."
docker push "${ROUTER_REPO}:latest"

info "Pushing OpenClaw image..."
docker push "${OPENCLAW_REPO}:latest"

info "Pushing Sandbox image..."
docker push "${SANDBOX_REPO}:latest"

info "Pushing Sandbox Browser image..."
docker push "${SANDBOX_BROWSER_REPO}:latest"

info "All images pushed to ECR."
