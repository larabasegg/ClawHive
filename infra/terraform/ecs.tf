# ── ECS Cluster ──
resource "aws_ecs_cluster" "main" {
  name = var.project

  setting {
    name  = "containerInsights"
    value = "enabled"
  }

  tags = { Name = var.project }
}

# ── Capacity Provider (EC2 ASG-backed) ──
resource "aws_ecs_capacity_provider" "ec2" {
  name = "${var.project}-ec2"

  auto_scaling_group_provider {
    auto_scaling_group_arn         = aws_autoscaling_group.ecs.arn
    managed_termination_protection = "DISABLED"

    managed_scaling {
      status          = "ENABLED"
      target_capacity = 100
    }
  }
}

resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = [aws_ecs_capacity_provider.ec2.name]

  default_capacity_provider_strategy {
    capacity_provider = aws_ecs_capacity_provider.ec2.name
    weight            = 1
  }
}

# ── ECS-optimized AMI ──
data "aws_ssm_parameter" "ecs_ami" {
  name = "/aws/service/ecs/optimized-ami/amazon-linux-2023/recommended/image_id"
}

# ── Launch template ──
resource "aws_launch_template" "ecs" {
  name_prefix   = "${var.project}-ecs-"
  image_id      = data.aws_ssm_parameter.ecs_ami.value
  instance_type = var.ec2_instance_type

  iam_instance_profile {
    arn = aws_iam_instance_profile.ec2.arn
  }

  vpc_security_group_ids = [aws_security_group.ecs.id]

  user_data = base64encode(templatefile("${path.module}/templates/user-data.sh.tpl", {
    cluster_name              = aws_ecs_cluster.main.name
    aws_region                = var.aws_region
    ecr_account_id            = data.aws_caller_identity.current.account_id
    sandbox_ecr_uri           = aws_ecr_repository.repos["sandbox"].repository_url
    sandbox_browser_ecr_uri   = aws_ecr_repository.repos["sandbox-browser"].repository_url
    efs_id                    = aws_efs_file_system.main.id
    efs_ap_openclaw_state     = aws_efs_access_point.openclaw_state.id
  }))

  tag_specifications {
    resource_type = "instance"
    tags          = { Name = "${var.project}-ecs-instance" }
  }

  lifecycle { create_before_destroy = true }
}

# ── Auto Scaling Group ──
resource "aws_autoscaling_group" "ecs" {
  name_prefix         = "${var.project}-ecs-"
  min_size            = 1
  max_size            = 1
  desired_capacity    = 1
  vpc_zone_identifier = [aws_subnet.private[0].id]

  launch_template {
    id      = aws_launch_template.ecs.id
    version = "$Latest"
  }

  tag {
    key                 = "AmazonECSManaged"
    value               = "true"
    propagate_at_launch = true
  }

  lifecycle { create_before_destroy = true }
}
