# ═══════════════════════════════════════════════════════════════
# Core task definition: router + openclaw in one task
# ═══════════════════════════════════════════════════════════════

locals {
  openclaw_state_path = "/mnt/efs/openclaw-state"

  # Build the secrets list for the openclaw container dynamically
  # to avoid passing empty strings for optional secrets
  openclaw_secrets = concat(
    [{ name = "OPENCLAW_GATEWAY_TOKEN", valueFrom = aws_secretsmanager_secret.gateway_token.arn }],
    var.anthropic_api_key != "" ? [{ name = "ANTHROPIC_API_KEY", valueFrom = aws_secretsmanager_secret.anthropic_api_key[0].arn }] : [],
    var.openai_api_key != "" ? [{ name = "OPENAI_API_KEY", valueFrom = aws_secretsmanager_secret.openai_api_key[0].arn }] : [],
    var.telegram_bot_token != "" ? [{ name = "TELEGRAM_BOT_TOKEN", valueFrom = aws_secretsmanager_secret.telegram_bot_token[0].arn }] : [],
    var.telegram_secret_token != "" ? [{ name = "TELEGRAM_SECRET_TOKEN", valueFrom = aws_secretsmanager_secret.telegram_secret_token[0].arn }] : [],
    var.slack_bot_token != "" ? [{ name = "SLACK_BOT_TOKEN", valueFrom = aws_secretsmanager_secret.slack_bot_token[0].arn }] : [],
    var.slack_signing_secret != "" ? [{ name = "SLACK_SIGNING_SECRET", valueFrom = aws_secretsmanager_secret.slack_signing_secret[0].arn }] : [],
    var.slack_app_token != "" ? [{ name = "SLACK_APP_TOKEN", valueFrom = aws_secretsmanager_secret.slack_app_token[0].arn }] : [],
    var.discord_bot_token != "" ? [{ name = "DISCORD_BOT_TOKEN", valueFrom = aws_secretsmanager_secret.discord_bot_token[0].arn }] : [],
  )

  router_secrets = concat(
    [
      { name = "DATABASE_URL", valueFrom = aws_secretsmanager_secret.database_url.arn },
      { name = "JWT_SECRET", valueFrom = aws_secretsmanager_secret.jwt_secret.arn },
      { name = "ADMIN_API_KEY", valueFrom = aws_secretsmanager_secret.admin_api_key.arn },
      { name = "OPENCLAW_GATEWAY_TOKEN", valueFrom = aws_secretsmanager_secret.gateway_token.arn },
      { name = "CREDENTIAL_ENCRYPTION_KEY", valueFrom = aws_secretsmanager_secret.credential_encryption_key.arn },
    ],
    var.slack_bot_token != "" ? [{ name = "SLACK_BOT_TOKEN", valueFrom = aws_secretsmanager_secret.slack_bot_token[0].arn }] : [],
    var.slack_signing_secret != "" ? [{ name = "SLACK_SIGNING_SECRET", valueFrom = aws_secretsmanager_secret.slack_signing_secret[0].arn }] : [],
    var.twilio_auth_token != "" ? [{ name = "TWILIO_AUTH_TOKEN", valueFrom = aws_secretsmanager_secret.twilio_auth_token[0].arn }] : [],
    var.telegram_secret_token != "" ? [{ name = "TELEGRAM_SECRET_TOKEN", valueFrom = aws_secretsmanager_secret.telegram_secret_token[0].arn }] : [],
  )
}

resource "aws_ecs_task_definition" "core" {
  family             = "${var.project}-core"
  network_mode       = "host"
  task_role_arn      = aws_iam_role.ecs_task.arn
  execution_role_arn = aws_iam_role.ecs_task_execution.arn

  # Total task resources (shared by both containers)
  cpu    = "1536"
  memory = "3072"

  volume {
    name      = "docker-sock"
    host_path = "/var/run/docker.sock"
  }

  volume {
    name = "openclaw-state"
    efs_volume_configuration {
      file_system_id     = aws_efs_file_system.main.id
      transit_encryption = "ENABLED"
      authorization_config {
        access_point_id = aws_efs_access_point.openclaw_state.id
        iam             = "ENABLED"
      }
    }
  }

  volume {
    name = "openclaw-workspace"
    efs_volume_configuration {
      file_system_id     = aws_efs_file_system.main.id
      transit_encryption = "ENABLED"
      authorization_config {
        access_point_id = aws_efs_access_point.openclaw_workspace.id
        iam             = "ENABLED"
      }
    }
  }

  volume {
    name = "router-identity-private"
    efs_volume_configuration {
      file_system_id     = aws_efs_file_system.main.id
      transit_encryption = "ENABLED"
      authorization_config {
        access_point_id = aws_efs_access_point.router_identity_private.id
        iam             = "ENABLED"
      }
    }
  }

  volume {
    name = "router-identity-public"
    efs_volume_configuration {
      file_system_id     = aws_efs_file_system.main.id
      transit_encryption = "ENABLED"
      authorization_config {
        access_point_id = aws_efs_access_point.router_identity_public.id
        iam             = "ENABLED"
      }
    }
  }

  container_definitions = jsonencode([
    # ── OpenClaw container (starts first) ──
    {
      name      = "openclaw"
      image     = "${aws_ecr_repository.repos["openclaw"].repository_url}:latest"
      cpu       = 1024
      memory    = 2048
      essential = true

      restartPolicy = {
        enabled              = true
        restartAttemptPeriod = 60
      }

      portMappings = [
        { containerPort = 18789, protocol = "tcp" },
        { containerPort = 8788, protocol = "tcp" },
      ]

      environment = [
        { name = "OPENCLAW_STATE_DIR", value = local.openclaw_state_path },
        { name = "OPENCLAW_PRIMARY_MODEL", value = var.openclaw_primary_model },
        { name = "OPENCLAW_FORCE_AGENT_MODEL_OVERRIDES", value = tostring(var.openclaw_force_agent_model_overrides) },
        { name = "OPENCLAW_SANDBOX_MODE", value = "all" },
        { name = "OPENCLAW_SANDBOX_SCOPE", value = "agent" },
        { name = "OPENCLAW_SANDBOX_WORKSPACE_ACCESS", value = "rw" },
        { name = "OPENCLAW_SANDBOX_NETWORK", value = "bridge" },
        { name = "OPENCLAW_SANDBOX_IMAGE", value = "clawhive-sandbox:bookworm-slim" },
        { name = "OPENCLAW_SANDBOX_BROWSER_IMAGE", value = "clawhive-sandbox-browser:bookworm-slim" },
        { name = "ROUTER_IDENTITY_PUBLIC_PATH", value = "/data/router-identity/public/device-identity.json" },
        { name = "ROUTER_IDENTITY_WAIT_SEC", value = "15" },
        { name = "TELEGRAM_WEBHOOK_URL", value = "${aws_apigatewayv2_stage.default.invoke_url}webhooks/telegram" },
        { name = "TELEGRAM_WEBHOOK_PATH", value = "/telegram-webhook" },
        { name = "TELEGRAM_LOCAL_PROXY_PORT", value = "8788" },
      ]

      secrets = local.openclaw_secrets

      mountPoints = [
        { sourceVolume = "docker-sock", containerPath = "/var/run/docker.sock", readOnly = false },
        { sourceVolume = "openclaw-state", containerPath = local.openclaw_state_path, readOnly = false },
        { sourceVolume = "openclaw-workspace", containerPath = "/root/clawd", readOnly = false },
        { sourceVolume = "router-identity-public", containerPath = "/data/router-identity/public", readOnly = true },
      ]

      healthCheck = {
        command     = ["CMD-SHELL", "node -e \"const s=require('net').createConnection(18789,'127.0.0.1');s.on('connect',()=>{s.end();process.exit(0)});s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),3000)\""]
        interval    = 30
        timeout     = 10
        retries     = 5
        startPeriod = 120
      }

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.openclaw.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "openclaw"
        }
      }
    },

    # ── Router container (starts after openclaw) ──
    {
      name      = "router"
      image     = "${aws_ecr_repository.repos["router"].repository_url}:latest"
      cpu       = 512
      memory    = 1024
      essential = true

      dependsOn = [
        { containerName = "openclaw", condition = "START" }
      ]

      portMappings = [
        { containerPort = 3000, protocol = "tcp" },
      ]

      environment = [
        { name = "PORT", value = "3000" },
        { name = "LOG_LEVEL", value = "info" },
        { name = "OPENCLAW_GATEWAY_URL", value = "http://127.0.0.1:18789" },
        { name = "OPENCLAW_WS_URL", value = "ws://127.0.0.1:18789" },
        { name = "OPENCLAW_TELEGRAM_INTERNAL_WEBHOOK_URL", value = "http://127.0.0.1:8788/telegram-webhook" },
        { name = "OPENCLAW_SLACK_INTERNAL_WEBHOOK_URL", value = "http://127.0.0.1:18789/slack/events" },
        { name = "ALLOW_PUBLIC_REGISTER", value = tostring(var.allow_public_register) },
        { name = "INJECTION_POLICY", value = var.injection_policy },
        { name = "DEVICE_IDENTITY_PRIVATE_PATH", value = "/data/router-identity/private/device-identity.json" },
        { name = "DEVICE_IDENTITY_PUBLIC_PATH", value = "/data/router-identity/public/device-identity.json" },
        { name = "OPENCLAW_STATE_DIR", value = "/mnt/efs/openclaw-state" },
      ]

      secrets = local.router_secrets

      mountPoints = [
        { sourceVolume = "router-identity-private", containerPath = "/data/router-identity/private", readOnly = false },
        { sourceVolume = "router-identity-public", containerPath = "/data/router-identity/public", readOnly = false },
        { sourceVolume = "openclaw-state", containerPath = "/mnt/efs/openclaw-state", readOnly = true },
      ]

      healthCheck = {
        command     = ["CMD-SHELL", "node -e \"fetch('http://localhost:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\""]
        interval    = 15
        timeout     = 5
        retries     = 3
        startPeriod = 30
      }

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.router.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "router"
        }
      }
    }
  ])

  tags = { Name = "${var.project}-core" }
}

# ═══════════════════════════════════════════════════════════════
# ECS Service
# ═══════════════════════════════════════════════════════════════

resource "aws_ecs_service" "core" {
  name            = "${var.project}-core"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.core.arn
  desired_count   = 1

  enable_execute_command = true

  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100
  health_check_grace_period_seconds  = 300

  capacity_provider_strategy {
    capacity_provider = aws_ecs_capacity_provider.ec2.name
    weight            = 1
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.router.arn
    container_name   = "router"
    container_port   = 3000
  }

  depends_on = [aws_lb_listener.http]
}
