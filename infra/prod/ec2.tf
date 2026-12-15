# The production server. Created in the console on 2026-10-31 and imported (imports.tf).
# Never let a plan replace it: everything on the server (database, .env.production, certificates) lives on its root volume.
resource "aws_instance" "web" {
  ami                    = "ami-030be4a60317343e1"
  instance_type          = "t4g.small"
  subnet_id              = "subnet-015fa0b3d7e1f4580"
  vpc_security_group_ids = [aws_security_group.web.id]
  key_name               = "Lecta-key" # emergency SSH only, see infra/README.md
  iam_instance_profile   = aws_iam_instance_profile.web.name

  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 2
  }

  tags = {
    Name   = "Lecta Server"
    Backup = "daily" # picked up by the snapshot policy in dlm.tf
  }

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [ami, user_data, user_data_base64]
  }
}

resource "aws_eip" "web" {
  domain   = "vpc"
  instance = aws_instance.web.id

  lifecycle {
    prevent_destroy = true
  }
}
