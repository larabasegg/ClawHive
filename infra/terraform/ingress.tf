# ═══════════════════════════════════════════════════════════════
# Internal ALB (private, receives traffic from API Gateway)
# ═══════════════════════════════════════════════════════════════

resource "aws_lb" "internal" {
  name               = "${var.project}-internal"
  internal           = true
  load_balancer_type = "application"
  security_groups    = [aws_security_group.ingress_alb.id]
  subnets            = aws_subnet.private[*].id

  tags = { Name = "${var.project}-internal-alb" }
}

resource "aws_lb_target_group" "router" {
  name     = "${var.project}-router"
  port     = 3000
  protocol = "HTTP"
  vpc_id   = aws_vpc.main.id

  health_check {
    path                = "/health"
    port                = "traffic-port"
    healthy_threshold   = 2
    unhealthy_threshold = 3
    timeout             = 5
    interval            = 15
    matcher             = "200"
  }

  tags = { Name = "${var.project}-router-tg" }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.internal.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.router.arn
  }
}

# ═══════════════════════════════════════════════════════════════
# API Gateway HTTP API (public HTTPS — no custom domain needed)
# ═══════════════════════════════════════════════════════════════

resource "aws_apigatewayv2_api" "main" {
  name          = var.project
  protocol_type = "HTTP"

  tags = { Name = "${var.project}-apigw" }
}

resource "aws_apigatewayv2_vpc_link" "main" {
  name               = "${var.project}-vpclink"
  security_group_ids = [aws_security_group.vpc_link.id]
  subnet_ids         = aws_subnet.private[*].id

  tags = { Name = "${var.project}-vpclink" }
}

resource "aws_apigatewayv2_integration" "alb" {
  api_id             = aws_apigatewayv2_api.main.id
  integration_type   = "HTTP_PROXY"
  integration_method = "ANY"
  integration_uri    = aws_lb_listener.http.arn
  connection_type    = "VPC_LINK"
  connection_id      = aws_apigatewayv2_vpc_link.main.id

  payload_format_version = "1.0"
}

resource "aws_apigatewayv2_route" "proxy" {
  api_id    = aws_apigatewayv2_api.main.id
  route_key = "ANY /{proxy+}"
  target    = "integrations/${aws_apigatewayv2_integration.alb.id}"
}

resource "aws_apigatewayv2_route" "root" {
  api_id    = aws_apigatewayv2_api.main.id
  route_key = "ANY /"
  target    = "integrations/${aws_apigatewayv2_integration.alb.id}"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.main.id
  name        = "$default"
  auto_deploy = true

  tags = { Name = "${var.project}-default-stage" }
}
