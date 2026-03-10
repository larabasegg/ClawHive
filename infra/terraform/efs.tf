resource "aws_efs_file_system" "main" {
  creation_token = "${var.project}-efs"
  encrypted      = true

  tags = { Name = "${var.project}-efs" }
}

resource "aws_efs_mount_target" "private" {
  count           = 2
  file_system_id  = aws_efs_file_system.main.id
  subnet_id       = aws_subnet.private[count.index].id
  security_groups = [aws_security_group.efs.id]
}

# ── Access points for volume isolation ──

resource "aws_efs_access_point" "openclaw_state" {
  file_system_id = aws_efs_file_system.main.id

  posix_user {
    uid = 0
    gid = 0
  }

  root_directory {
    path = "/openclaw-state"
    creation_info {
      owner_uid   = 0
      owner_gid   = 0
      permissions = "0755"
    }
  }

  tags = { Name = "${var.project}-ap-openclaw-state" }
}

resource "aws_efs_access_point" "openclaw_workspace" {
  file_system_id = aws_efs_file_system.main.id

  posix_user {
    uid = 0
    gid = 0
  }

  root_directory {
    path = "/openclaw-workspace"
    creation_info {
      owner_uid   = 0
      owner_gid   = 0
      permissions = "0755"
    }
  }

  tags = { Name = "${var.project}-ap-openclaw-workspace" }
}

resource "aws_efs_access_point" "router_identity_private" {
  file_system_id = aws_efs_file_system.main.id

  posix_user {
    uid = 1000
    gid = 1000
  }

  root_directory {
    path = "/router-identity-private"
    creation_info {
      owner_uid   = 1000
      owner_gid   = 1000
      permissions = "0700"
    }
  }

  tags = { Name = "${var.project}-ap-identity-private" }
}

resource "aws_efs_access_point" "router_identity_public" {
  file_system_id = aws_efs_file_system.main.id

  posix_user {
    uid = 1000
    gid = 1000
  }

  root_directory {
    path = "/router-identity-public"
    creation_info {
      owner_uid   = 1000
      owner_gid   = 1000
      permissions = "0755"
    }
  }

  tags = { Name = "${var.project}-ap-identity-public" }
}
