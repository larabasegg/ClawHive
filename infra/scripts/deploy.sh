#!/usr/bin/env bash
# ClawGate — One-click deploy to AWS
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TF_DIR="$SCRIPT_DIR/../terraform"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# ── Colors ──
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; NC='\033[0m'
info()  { echo -e "${GREEN}[INFO]${NC} $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC} $*"; }
error() { echo -e "${RED}[ERROR]${NC} $*" >&2; exit 1; }

# ── Step 1: Validate prerequisites ──
info "Checking prerequisites..."
command -v aws       >/dev/null 2>&1 || error "aws CLI not found. Install: https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"
command -v terraform >/dev/null 2>&1 || error "terraform not found. Install: https://developer.hashicorp.com/terraform/install"
command -v docker    >/dev/null 2>&1 || error "docker not found. Install Docker Desktop."
aws sts get-caller-identity >/dev/null 2>&1 || error "AWS credentials not configured. Run: aws configure"
docker info >/dev/null 2>&1 || error "Docker daemon not running."

if [ ! -f "$TF_DIR/terraform.tfvars" ]; then
  error "Missing terraform.tfvars. Copy terraform.tfvars.example to terraform.tfvars and fill in your API keys."
fi

info "All prerequisites OK."

# ── Step 2: Terraform init + apply ──
info "Initializing Terraform..."
cd "$TF_DIR"
terraform init

info "Applying Terraform (this creates all AWS resources — takes ~10 minutes)..."
terraform apply -auto-approve

# ── Step 3: Build and push Docker images ──
info "Building and pushing Docker images to ECR..."
"$SCRIPT_DIR/build-push.sh"

# ── Step 4: Pull sandbox image on EC2 host ──
CLUSTER=$(terraform output -raw ecs_cluster_name)
SERVICE=$(terraform output -raw ecs_service_name)
SANDBOX_ECR_URI=$(terraform output -raw ecr_repo_sandbox)
SANDBOX_BROWSER_ECR_URI=$(terraform output -raw ecr_repo_sandbox_browser)
AWS_REGION=$(terraform output -raw 2>/dev/null aws_region || echo "eu-west-1")

info "Pulling sandbox image onto EC2 host..."
INSTANCE_ARN=$(aws ecs list-container-instances --cluster "$CLUSTER" --query 'containerInstanceArns[0]' --output text)
EC2_ID=$(aws ecs describe-container-instances --cluster "$CLUSTER" --container-instances "$INSTANCE_ARN" --query 'containerInstances[0].ec2InstanceId' --output text)

ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
REGION=$(aws configure get region || echo "eu-west-1")

CMD_ID=$(aws ssm send-command \
  --instance-ids "$EC2_ID" \
  --document-name "AWS-RunShellScript" \
  --parameters "commands=[
    'aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin ${ACCOUNT_ID}.dkr.ecr.${REGION}.amazonaws.com',
    'docker pull ${SANDBOX_ECR_URI}:latest',
    'docker tag ${SANDBOX_ECR_URI}:latest clawgate-sandbox:bookworm-slim',
    'docker pull ${SANDBOX_BROWSER_ECR_URI}:latest',
    'docker tag ${SANDBOX_BROWSER_ECR_URI}:latest clawgate-sandbox-browser:bookworm-slim'
  ]" \
  --query 'Command.CommandId' --output text)

info "Waiting for sandbox image pulls (command: $CMD_ID)..."
aws ssm wait command-executed --command-id "$CMD_ID" --instance-id "$EC2_ID" 2>/dev/null || true
sleep 5
STATUS=$(aws ssm get-command-invocation --command-id "$CMD_ID" --instance-id "$EC2_ID" --query 'Status' --output text 2>/dev/null || echo "Unknown")
if [ "$STATUS" = "Success" ]; then
  info "Sandbox images ready on EC2 host."
else
  warn "Sandbox image pull status: $STATUS — check SSM command output if sandbox fails."
fi

# ── Step 5: Force ECS service update to pull new images ──
info "Forcing ECS service redeployment..."
aws ecs update-service \
  --cluster "$CLUSTER" \
  --service "$SERVICE" \
  --force-new-deployment \
  --query 'service.serviceName' \
  --output text

# ── Step 6: Wait for service to stabilize ──
info "Waiting for ECS service to stabilize (this may take a few minutes)..."
aws ecs wait services-stable --cluster "$CLUSTER" --services "$SERVICE" || warn "Service did not stabilize within timeout. Check ECS console."

# ── Step 7: Run database migrations ──
info "Running database migrations..."
"$SCRIPT_DIR/migrate.sh"

# ── Step 8: Verify health ──
API_URL=$(terraform output -raw api_gateway_url)
info "Checking health endpoint..."
HEALTH_STATUS=$(curl -s -o /dev/null -w '%{http_code}' "${API_URL}/health" || true)
if [ "$HEALTH_STATUS" = "200" ]; then
  info "Health check passed!"
else
  warn "Health check returned HTTP $HEALTH_STATUS — service may still be starting."
fi

# ── Step 9: Print outputs ──
echo ""
echo "============================================================"
echo "  ClawGate deployment complete!"
echo "============================================================"
echo ""
echo "API Gateway URL:     $(terraform output -raw api_gateway_url)"
echo ""
echo "Webhook URLs (register with channel providers):"
echo "  Telegram:  $(terraform output -raw webhook_url_telegram)"
echo "  Slack:     $(terraform output -raw webhook_url_slack)"
echo "  WhatsApp:  $(terraform output -raw webhook_url_whatsapp)"
echo ""
echo "ECR Repositories:"
echo "  Router:    $(terraform output -raw ecr_repo_router)"
echo "  OpenClaw:  $(terraform output -raw ecr_repo_openclaw)"
echo "  Sandbox:   $(terraform output -raw ecr_repo_sandbox)"
echo ""
echo "Next steps:"
echo "  1. Bootstrap admin access:"
echo "     ADMIN_KEY=\$(cd $TF_DIR && terraform output -raw admin_api_key)"
echo "     curl -X POST ${API_URL}/api/v1/auth/token \\"
echo "       -H 'Content-Type: application/json' \\"
echo "       -H \"Authorization: Bearer \$ADMIN_KEY\" \\"
echo "       -d '{\"sub\": \"admin\", \"role\": \"admin\"}'"
echo ""
echo "  2. Register webhook URLs with your channel providers"
echo "     (Telegram BotFather, Slack App settings, etc.)"
echo ""
echo "============================================================"
