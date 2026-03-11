#!/bin/bash
set -euo pipefail

# Configure ECS agent
cat >> /etc/ecs/ecs.config <<EOF
ECS_CLUSTER=${cluster_name}
ECS_ENABLE_CONTAINER_METADATA=true
ECS_LOGLEVEL=info
EOF

# Mount EFS openclaw-state on the HOST so sandbox containers created via
# docker.sock see the same workspace files as the ECS-managed OpenClaw container.
yum install -y amazon-efs-utils || true
mkdir -p /mnt/efs/openclaw-state
mount -t efs -o tls,accesspoint=${efs_ap_openclaw_state} ${efs_id}:/ /mnt/efs/openclaw-state

# Persist across reboots
echo "${efs_id}:/ /mnt/efs/openclaw-state efs _netdev,tls,accesspoint=${efs_ap_openclaw_state} 0 0" >> /etc/fstab

# Authenticate Docker with ECR
aws ecr get-login-password --region ${aws_region} \
  | docker login --username AWS --password-stdin ${ecr_account_id}.dkr.ecr.${aws_region}.amazonaws.com

# Pre-pull the sandbox image and tag it locally so OpenClaw can spawn
# containers via docker.sock without needing ECR auth
docker pull ${sandbox_ecr_uri}:latest || true
docker tag ${sandbox_ecr_uri}:latest clawhive-sandbox:bookworm-slim || true

# Pre-pull the sandbox browser image for OpenClaw's browser tool
docker pull ${sandbox_browser_ecr_uri}:latest || true
docker tag ${sandbox_browser_ecr_uri}:latest clawhive-sandbox-browser:bookworm-slim || true
