# Daily snapshot of the server's volumes, 7 kept. This is the whole-server recovery path
# (the root volume also holds .env.production, which the pg_dump backups do not).
# Targets the instance tag Backup=daily (ec2.tf). A tag on the volume itself would fight with
# aws_instance, which owns the root volume's tags through provider default_tags.
data "aws_iam_policy_document" "dlm_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["dlm.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "dlm" {
  name               = "lecta-dlm"
  assume_role_policy = data.aws_iam_policy_document.dlm_assume.json
}

resource "aws_iam_role_policy_attachment" "dlm" {
  role       = aws_iam_role.dlm.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSDataLifecycleManagerServiceRole"
}

resource "aws_dlm_lifecycle_policy" "server" {
  description        = "Lecta server daily snapshots"
  execution_role_arn = aws_iam_role.dlm.arn
  state              = "ENABLED"

  policy_details {
    resource_types = ["INSTANCE"]
    target_tags = {
      Backup = "daily"
    }

    schedule {
      name      = "daily-0400-kst"
      copy_tags = true

      create_rule {
        interval      = 24
        interval_unit = "HOURS"
        times         = ["19:00"]
      }

      retain_rule {
        count = 7
      }
    }
  }
}
