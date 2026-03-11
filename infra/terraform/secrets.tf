# ── Auto-generated internal secrets ──
resource "random_password" "db_password" {
  length  = 32
  special = false
}

resource "random_password" "jwt_secret" {
  length  = 64
  special = false
}

resource "random_password" "admin_api_key" {
  length  = 48
  special = false
}

resource "random_password" "gateway_token" {
  length  = 48
  special = false
}

resource "random_password" "credential_encryption_key" {
  length  = 32
  special = false
}

# ── Secrets Manager entries ──

resource "aws_secretsmanager_secret" "database_url" {
  name                    = "${var.project}/database-url"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "database_url" {
  secret_id     = aws_secretsmanager_secret.database_url.id
  secret_string = "postgres://clawhive:${random_password.db_password.result}@${aws_db_instance.main.endpoint}/clawhive?sslmode=no-verify"
}

resource "aws_secretsmanager_secret" "jwt_secret" {
  name                    = "${var.project}/jwt-secret"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "jwt_secret" {
  secret_id     = aws_secretsmanager_secret.jwt_secret.id
  secret_string = random_password.jwt_secret.result
}

resource "aws_secretsmanager_secret" "admin_api_key" {
  name                    = "${var.project}/admin-api-key"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "admin_api_key" {
  secret_id     = aws_secretsmanager_secret.admin_api_key.id
  secret_string = random_password.admin_api_key.result
}

resource "aws_secretsmanager_secret" "gateway_token" {
  name                    = "${var.project}/gateway-token"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "gateway_token" {
  secret_id     = aws_secretsmanager_secret.gateway_token.id
  secret_string = random_password.gateway_token.result
}

resource "aws_secretsmanager_secret" "credential_encryption_key" {
  name                    = "${var.project}/credential-encryption-key"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "credential_encryption_key" {
  secret_id     = aws_secretsmanager_secret.credential_encryption_key.id
  secret_string = random_password.credential_encryption_key.result
}

# ── User-provided secrets (from tfvars) ──

resource "aws_secretsmanager_secret" "anthropic_api_key" {
  count                   = var.anthropic_api_key != "" ? 1 : 0
  name                    = "${var.project}/anthropic-api-key"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "anthropic_api_key" {
  count         = var.anthropic_api_key != "" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.anthropic_api_key[0].id
  secret_string = var.anthropic_api_key
}

resource "aws_secretsmanager_secret" "openai_api_key" {
  count                   = var.openai_api_key != "" ? 1 : 0
  name                    = "${var.project}/openai-api-key"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "openai_api_key" {
  count         = var.openai_api_key != "" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.openai_api_key[0].id
  secret_string = var.openai_api_key
}

resource "aws_secretsmanager_secret" "telegram_bot_token" {
  count                   = var.telegram_bot_token != "" ? 1 : 0
  name                    = "${var.project}/telegram-bot-token"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "telegram_bot_token" {
  count         = var.telegram_bot_token != "" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.telegram_bot_token[0].id
  secret_string = var.telegram_bot_token
}

resource "aws_secretsmanager_secret" "telegram_secret_token" {
  count                   = var.telegram_secret_token != "" ? 1 : 0
  name                    = "${var.project}/telegram-secret-token"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "telegram_secret_token" {
  count         = var.telegram_secret_token != "" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.telegram_secret_token[0].id
  secret_string = var.telegram_secret_token
}

resource "aws_secretsmanager_secret" "slack_bot_token" {
  count                   = var.slack_bot_token != "" ? 1 : 0
  name                    = "${var.project}/slack-bot-token"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "slack_bot_token" {
  count         = var.slack_bot_token != "" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.slack_bot_token[0].id
  secret_string = var.slack_bot_token
}

resource "aws_secretsmanager_secret" "slack_signing_secret" {
  count                   = var.slack_signing_secret != "" ? 1 : 0
  name                    = "${var.project}/slack-signing-secret"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "slack_signing_secret" {
  count         = var.slack_signing_secret != "" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.slack_signing_secret[0].id
  secret_string = var.slack_signing_secret
}

resource "aws_secretsmanager_secret" "slack_app_token" {
  count                   = var.slack_app_token != "" ? 1 : 0
  name                    = "${var.project}/slack-app-token"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "slack_app_token" {
  count         = var.slack_app_token != "" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.slack_app_token[0].id
  secret_string = var.slack_app_token
}

resource "aws_secretsmanager_secret" "discord_bot_token" {
  count                   = var.discord_bot_token != "" ? 1 : 0
  name                    = "${var.project}/discord-bot-token"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "discord_bot_token" {
  count         = var.discord_bot_token != "" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.discord_bot_token[0].id
  secret_string = var.discord_bot_token
}

resource "aws_secretsmanager_secret" "twilio_auth_token" {
  count                   = var.twilio_auth_token != "" ? 1 : 0
  name                    = "${var.project}/twilio-auth-token"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "twilio_auth_token" {
  count         = var.twilio_auth_token != "" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.twilio_auth_token[0].id
  secret_string = var.twilio_auth_token
}
