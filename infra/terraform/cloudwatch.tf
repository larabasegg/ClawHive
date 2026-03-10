resource "aws_cloudwatch_log_group" "router" {
  name              = "/ecs/${var.project}/router"
  retention_in_days = 14

  tags = { Name = "${var.project}-router-logs" }
}

resource "aws_cloudwatch_log_group" "openclaw" {
  name              = "/ecs/${var.project}/openclaw"
  retention_in_days = 14

  tags = { Name = "${var.project}-openclaw-logs" }
}
