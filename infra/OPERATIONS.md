# ClawGate — AWS Operations Guide

All commands assume you have AWS CLI configured with the correct credentials and region (`eu-west-1`).

## Prerequisites

```bash
# Verify credentials
aws sts get-caller-identity

# Set region (if not in your profile)
export AWS_DEFAULT_REGION=eu-west-1
```

The Session Manager plugin is required for `ecs execute-command`. Install it:
https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html

---

## Quick Health Check

```bash
# Service status (desired vs running count)
aws ecs describe-services --cluster clawgate --services clawgate-core \
  --query 'services[0].{status:status,desired:desiredCount,running:runningCount}' --output table

# Container health
TASK_ARN=$(aws ecs list-tasks --cluster clawgate --service-name clawgate-core \
  --desired-status RUNNING --query 'taskArns[0]' --output text)

aws ecs describe-tasks --cluster clawgate --tasks "$TASK_ARN" \
  --query 'tasks[0].containers[*].{name:name,status:lastStatus,health:healthStatus}' --output table

# Recent service events (deployments, failures)
aws ecs describe-services --cluster clawgate --services clawgate-core \
  --query 'services[0].events[:10].{time:createdAt,message:message}' --output table
```

---

## Monitoring Deployments

```bash
# Watch deployment progress
aws ecs describe-services --cluster clawgate --services clawgate-core \
  --query 'services[0].deployments[*].{status:status,desired:desiredCount,running:runningCount,pending:pendingCount,rollout:rolloutState}' \
  --output table

# Force a new deployment (picks up latest task definition)
aws ecs update-service --cluster clawgate --service clawgate-core --force-new-deployment

# Check why a task failed
STOPPED_TASK=$(aws ecs list-tasks --cluster clawgate --service-name clawgate-core \
  --desired-status STOPPED --query 'taskArns[0]' --output text)

aws ecs describe-tasks --cluster clawgate --tasks "$STOPPED_TASK" \
  --query 'tasks[0].{reason:stoppedReason,containers:containers[*].{name:name,exitCode:exitCode,reason:reason}}' \
  --output json
```

---

## Viewing Logs

```bash
# OpenClaw logs (last 30 minutes)
aws logs filter-log-events --log-group-name /ecs/clawgate/openclaw \
  --start-time $(($(date +%s)*1000 - 1800000)) --limit 50 \
  --query 'events[].message' --output text

# Router logs (last 30 minutes)
aws logs filter-log-events --log-group-name /ecs/clawgate/router \
  --start-time $(($(date +%s)*1000 - 1800000)) --limit 50 \
  --query 'events[].message' --output text

# Search logs for errors
aws logs filter-log-events --log-group-name /ecs/clawgate/router \
  --filter-pattern "error" \
  --start-time $(($(date +%s)*1000 - 3600000)) --limit 20 \
  --query 'events[].message' --output text
```

You can also view logs in the AWS Console:
**CloudWatch > Log groups > /ecs/clawgate/openclaw** (or `/router`)

---

## Shell Access

Get the running task ARN first (used by all commands below):

```bash
TASK_ARN=$(aws ecs list-tasks --cluster clawgate --service-name clawgate-core \
  --desired-status RUNNING --query 'taskArns[0]' --output text)
```

### Interactive shell

```bash
# Into the OpenClaw container
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive --command "/bin/bash"

# Into the Router container
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container router --interactive --command "/bin/bash"
```

### Run a single command

```bash
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive --command "ls -la /mnt/efs/openclaw-state/"
```

---

## Listing Containers

```bash
# All containers on the EC2 host (ECS-managed + sandboxes)
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.CreatedAt}}'"

# Only running containers
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker ps --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'"

# Only sandbox containers
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker ps --filter 'name=openclaw-sbx' --format 'table {{.Names}}\t{{.Status}}\t{{.CreatedAt}}'"
```

---

## User Workspaces & Files

Sandbox containers are where user code runs. Each agent session gets its own sandbox named `openclaw-sbx-agent-<agent>-<hash>`.

### List files in a sandbox workspace

```bash
# Replace SANDBOX_NAME with the actual container name from `docker ps`
SANDBOX_NAME="openclaw-sbx-agent-u-f7e9d0ec19e5-48d356e7"

aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker exec $SANDBOX_NAME ls -laR /workspace"
```

### Read a file

```bash
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker exec $SANDBOX_NAME cat /workspace/some-file.txt"
```

### Remove a file

```bash
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker exec $SANDBOX_NAME rm /workspace/some-file.txt"
```

### Upload a file into a sandbox

There's no direct upload command. Use `docker exec` with a heredoc or echo:

```bash
# Small text files — pipe content via echo
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker exec $SANDBOX_NAME sh -c 'echo \"file content here\" > /workspace/new-file.txt'"

# Larger files — base64 encode locally, decode inside the container
# 1. On your local machine:
base64 < local-file.txt
# 2. Copy the output and run:
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker exec $SANDBOX_NAME sh -c 'echo BASE64_STRING_HERE | base64 -d > /workspace/uploaded-file.txt'"
```

### Copy a file out of a sandbox

```bash
# Print file contents (copy/paste from terminal)
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker exec $SANDBOX_NAME cat /workspace/output.txt"

# For binary files, base64 encode first
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker exec $SANDBOX_NAME base64 /workspace/output.bin"
# Then decode locally: echo "BASE64_OUTPUT" | base64 -d > output.bin
```

---

## OpenClaw Configuration

```bash
# View the full OpenClaw config
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "cat /mnt/efs/openclaw-state/openclaw.json"

# View just the Slack channel config
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "node -e 'const c=JSON.parse(require(\"fs\").readFileSync(\"/mnt/efs/openclaw-state/openclaw.json\",\"utf8\"));console.log(JSON.stringify(c.channels?.slack,null,2))'"

# List agent directories
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "ls -la /mnt/efs/openclaw-state/agents/"
```

---

## Key Paths Reference

| Container | Path                                    | Description                                   |
| --------- | --------------------------------------- | --------------------------------------------- |
| openclaw  | `/mnt/efs/openclaw-state/`              | OpenClaw config & agent data (EFS, persists)  |
| openclaw  | `/mnt/efs/openclaw-state/openclaw.json` | Main gateway config                           |
| openclaw  | `/mnt/efs/openclaw-state/agents/`       | Per-agent configuration                       |
| openclaw  | `/root/clawd/`                          | Workspace & skills (EFS, persists)            |
| openclaw  | `/var/run/docker.sock`                  | Docker socket for sandbox management          |
| router    | `/data/router-identity/private/`        | Device identity private key                   |
| router    | `/data/router-identity/public/`         | Device identity public key                    |
| sandbox   | `/workspace/`                           | User workspace root inside sandbox containers |

---

## Troubleshooting

### Task won't start

```bash
# Check EC2 instance resources
INSTANCE_ARN=$(aws ecs list-container-instances --cluster clawgate --query 'containerInstanceArns[0]' --output text)
aws ecs describe-container-instances --cluster clawgate --container-instances "$INSTANCE_ARN" \
  --query 'containerInstances[0].{status:status,cpu:remainingResources[?name==`CPU`].integerValue|[0],mem:remainingResources[?name==`MEMORY`].integerValue|[0],agent:agentConnected}' \
  --output table
```

### Container keeps restarting

```bash
# Check the last stopped task for exit codes and reasons
aws ecs list-tasks --cluster clawgate --desired-status STOPPED --query 'taskArns[:3]' --output json
# Then describe each task to find the failure reason
```

### Sandbox image missing

```bash
# Verify the sandbox image exists on the EC2 host
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container openclaw --interactive \
  --command "docker images clawgate-sandbox"
```

### Test internal connectivity

```bash
# Test OpenClaw gateway from Router
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container router --interactive \
  --command "node -e 'fetch(\"http://127.0.0.1:18789\").then(r=>console.log(\"OpenClaw:\",r.status)).catch(e=>console.log(\"FAIL:\",e.message))'"

# Test Slack webhook endpoint
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container router --interactive \
  --command "node -e 'fetch(\"http://127.0.0.1:18789/slack/events\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:\"{}\"}).then(r=>console.log(\"Slack endpoint:\",r.status)).catch(e=>console.log(\"FAIL:\",e.message))'"

# Test Telegram webhook bridge
aws ecs execute-command --cluster clawgate --task "$TASK_ARN" \
  --container router --interactive \
  --command "node -e 'fetch(\"http://127.0.0.1:8788/telegram-webhook\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:\"{}\"}).then(r=>console.log(\"Telegram bridge:\",r.status)).catch(e=>console.log(\"FAIL:\",e.message))'"
```
