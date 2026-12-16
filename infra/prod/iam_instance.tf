# Role the server runs as: SSM agent, backup uploads, SSM command output, ECR image pulls.
data "aws_iam_policy_document" "web_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "web" {
  name               = "lecta-web"
  assume_role_policy = data.aws_iam_policy_document.web_assume.json
}

resource "aws_iam_role_policy_attachment" "web_ssm" {
  role       = aws_iam_role.web.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

data "aws_iam_policy_document" "web" {
  # Put only: a compromised server cannot read or delete earlier backups.
  statement {
    sid       = "PutBackups"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.backups.arn}/postgres/*"]
  }

  # Read only: the server renders .env.production from these at deploy time.
  statement {
    sid     = "ReadConfig"
    actions = ["ssm:GetParametersByPath"]
    resources = [
      "arn:aws:ssm:ap-northeast-2:478715310167:parameter/lecta/prod",
      "arn:aws:ssm:ap-northeast-2:478715310167:parameter/lecta/prod/*",
    ]
  }

  # Put only: event exports are overwritten by key, never read back by the server.
  statement {
    sid       = "PutEvents"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.events.arn}/*"]
  }

  statement {
    sid = "WriteSsmOutput"
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
      "logs:DescribeLogStreams",
    ]
    resources = [
      aws_cloudwatch_log_group.ssm.arn,
      "${aws_cloudwatch_log_group.ssm.arn}:*",
    ]
  }

  statement {
    sid       = "FindLogGroups"
    actions   = ["logs:DescribeLogGroups"]
    resources = ["*"]
  }

  statement {
    sid       = "EcrLogin"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  # Pull only: the server cannot push or delete images.
  statement {
    sid = "EcrPull"
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:GetDownloadUrlForLayer",
      "ecr:BatchGetImage",
    ]
    resources = [for r in aws_ecr_repository.app : r.arn]
  }
}

resource "aws_iam_role_policy" "web" {
  name   = "lecta-web"
  role   = aws_iam_role.web.id
  policy = data.aws_iam_policy_document.web.json
}

resource "aws_iam_instance_profile" "web" {
  name = "lecta-web"
  role = aws_iam_role.web.name
}
