output "api_gateway_url" {
  description = "Public HTTPS base URL (API Gateway)"
  value       = aws_apigatewayv2_stage.default.invoke_url
}

output "webhook_url_telegram" {
  description = "Telegram webhook URL — register with BotFather"
  value       = "${aws_apigatewayv2_stage.default.invoke_url}webhooks/telegram"
}

output "webhook_url_slack" {
  description = "Slack Events API webhook URL"
  value       = "${aws_apigatewayv2_stage.default.invoke_url}webhooks/slack/events"
}

output "webhook_url_whatsapp" {
  description = "Twilio WhatsApp webhook URL"
  value       = "${aws_apigatewayv2_stage.default.invoke_url}webhooks/whatsapp"
}

output "ecr_repo_router" {
  description = "ECR repository URI for Router image"
  value       = aws_ecr_repository.repos["router"].repository_url
}

output "ecr_repo_openclaw" {
  description = "ECR repository URI for OpenClaw image"
  value       = aws_ecr_repository.repos["openclaw"].repository_url
}

output "ecr_repo_sandbox" {
  description = "ECR repository URI for Sandbox image"
  value       = aws_ecr_repository.repos["sandbox"].repository_url
}

output "ecr_repo_sandbox_browser" {
  description = "ECR repository URI for Sandbox Browser image"
  value       = aws_ecr_repository.repos["sandbox-browser"].repository_url
}

output "rds_endpoint" {
  description = "RDS PostgreSQL endpoint"
  value       = aws_db_instance.main.endpoint
}

output "ecs_cluster_name" {
  description = "ECS cluster name"
  value       = aws_ecs_cluster.main.name
}

output "ecs_service_name" {
  description = "ECS service name"
  value       = aws_ecs_service.core.name
}

output "admin_api_key" {
  description = "Auto-generated admin API key (use for bootstrap)"
  value       = random_password.admin_api_key.result
  sensitive   = true
}
