# Read-only console access for teammates. Members are added by hand in the console.
# ViewOnlyAccess shows resource settings but not data (no S3 objects, no SSM parameter values).

# The group was created in the console before Terraform.
import {
  to = aws_iam_group.team
  id = "lecta"
}

resource "aws_iam_group" "team" {
  name = "lecta"
}

resource "aws_iam_group_policy_attachment" "view_only" {
  group      = aws_iam_group.team.name
  policy_arn = "arn:aws:iam::aws:policy/job-function/ViewOnlyAccess"
}

data "aws_caller_identity" "current" {}

# Logs of lecta only. Describe and query-result calls do not support resource-level limits.
data "aws_iam_policy_document" "team_read" {
  statement {
    sid     = "ReadLectaLogs"
    actions = ["logs:GetLogEvents", "logs:FilterLogEvents", "logs:StartQuery", "logs:StartLiveTail"]
    resources = [
      "arn:aws:logs:ap-northeast-2:${data.aws_caller_identity.current.account_id}:log-group:/lecta/*",
      "arn:aws:logs:ap-northeast-2:${data.aws_caller_identity.current.account_id}:log-group:/lecta/*:log-stream:*",
      "arn:aws:logs:ap-northeast-2:${data.aws_caller_identity.current.account_id}:log-group:/aws/lambda/lecta-*",
      "arn:aws:logs:ap-northeast-2:${data.aws_caller_identity.current.account_id}:log-group:/aws/lambda/lecta-*:log-stream:*",
    ]
  }

  statement {
    sid       = "LogQueryHousekeeping"
    actions   = ["logs:GetQueryResults", "logs:StopQuery", "logs:DescribeQueries"]
    resources = ["*"]
  }

  statement {
    sid       = "ReadMetricsAndAlarms"
    actions   = ["cloudwatch:GetMetricData", "cloudwatch:GetMetricStatistics", "cloudwatch:DescribeAlarms", "cloudwatch:GetDashboard"]
    resources = ["*"]
  }
}

resource "aws_iam_group_policy" "team_read" {
  name   = "lecta-team-read"
  group  = aws_iam_group.team.name
  policy = data.aws_iam_policy_document.team_read.json
}

# Without MFA a member can only manage their own password and MFA device.
data "aws_iam_policy_document" "require_mfa" {
  statement {
    sid    = "AllowSelfServiceWithoutMfa"
    effect = "Allow"
    actions = [
      "iam:ChangePassword",
      "iam:GetUser",
      "iam:ListMFADevices",
      "iam:CreateVirtualMFADevice",
      "iam:EnableMFADevice",
      "iam:ResyncMFADevice",
      "iam:ListVirtualMFADevices",
    ]
    resources = [
      "arn:aws:iam::${data.aws_caller_identity.current.account_id}:user/$${aws:username}",
      "arn:aws:iam::${data.aws_caller_identity.current.account_id}:mfa/$${aws:username}",
    ]
  }

  statement {
    sid    = "DenyEverythingElseWithoutMfa"
    effect = "Deny"
    not_actions = [
      "iam:ChangePassword",
      "iam:GetUser",
      "iam:ListMFADevices",
      "iam:CreateVirtualMFADevice",
      "iam:EnableMFADevice",
      "iam:ResyncMFADevice",
      "iam:ListVirtualMFADevices",
      "sts:GetSessionToken",
    ]
    resources = ["*"]

    condition {
      test     = "BoolIfExists"
      variable = "aws:MultiFactorAuthPresent"
      values   = ["false"]
    }
  }
}

resource "aws_iam_group_policy" "require_mfa" {
  name   = "lecta-require-mfa"
  group  = aws_iam_group.team.name
  policy = data.aws_iam_policy_document.require_mfa.json
}
