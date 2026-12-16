# Site-down alert: a Lambda calls /api/health every 5 minutes and fails when the
# site is unhealthy; a CloudWatch alarm on its errors emails the team via SNS
# after two failures in a row. Design: docs/superpowers/specs/2026-12-16-healthcheck-alert-design.md
data "archive_file" "healthcheck" {
  type        = "zip"
  source_dir  = "${path.module}/healthcheck"
  excludes    = ["index.d.mts"]
  output_path = "${path.module}/.build/healthcheck.zip"
}

data "aws_iam_policy_document" "healthcheck_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "healthcheck" {
  name               = "lecta-healthcheck"
  assume_role_policy = data.aws_iam_policy_document.healthcheck_assume.json
}

data "aws_iam_policy_document" "healthcheck" {
  statement {
    sid     = "WriteLogs"
    actions = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [
      aws_cloudwatch_log_group.healthcheck.arn,
      "${aws_cloudwatch_log_group.healthcheck.arn}:*",
    ]
  }
}

resource "aws_iam_role_policy" "healthcheck" {
  name   = "lecta-healthcheck"
  role   = aws_iam_role.healthcheck.id
  policy = data.aws_iam_policy_document.healthcheck.json
}

resource "aws_cloudwatch_log_group" "healthcheck" {
  name              = "/aws/lambda/lecta-healthcheck"
  retention_in_days = 14
}

resource "aws_lambda_function" "healthcheck" {
  function_name    = "lecta-healthcheck"
  role             = aws_iam_role.healthcheck.arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  memory_size      = 128
  timeout          = 30
  filename         = data.archive_file.healthcheck.output_path
  source_code_hash = data.archive_file.healthcheck.output_base64sha256

  environment {
    variables = {
      HEALTH_URL = var.health_url
    }
  }

  depends_on = [
    aws_cloudwatch_log_group.healthcheck,
    aws_iam_role_policy.healthcheck,
  ]
}

# A failed check must show up as exactly one error, so no automatic retries.
resource "aws_lambda_function_event_invoke_config" "healthcheck" {
  function_name                = aws_lambda_function.healthcheck.function_name
  maximum_retry_attempts       = 0
  maximum_event_age_in_seconds = 300
}

data "aws_iam_policy_document" "scheduler_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = ["478715310167"]
    }
  }
}

resource "aws_iam_role" "scheduler" {
  name               = "lecta-healthcheck-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_assume.json
}

data "aws_iam_policy_document" "scheduler" {
  statement {
    sid       = "InvokeHealthcheck"
    actions   = ["lambda:InvokeFunction"]
    resources = [aws_lambda_function.healthcheck.arn, aws_lambda_function.jobcheck.arn]
  }
}

resource "aws_iam_role_policy" "scheduler" {
  name   = "lecta-healthcheck-scheduler"
  role   = aws_iam_role.scheduler.id
  policy = data.aws_iam_policy_document.scheduler.json
}

resource "aws_scheduler_schedule" "healthcheck" {
  name                = "lecta-healthcheck"
  schedule_expression = "rate(5 minutes)"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.healthcheck.arn
    role_arn = aws_iam_role.scheduler.arn
  }
}

resource "aws_sns_topic" "alerts" {
  name = "lecta-alerts"
}

resource "aws_sns_topic_subscription" "alert_email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# Missing data counts as breaching so a stopped checker also raises the alarm.
resource "aws_cloudwatch_metric_alarm" "site_down" {
  alarm_name          = "lecta-site-down"
  alarm_description   = "Lecta /api/health failed twice in a row (5 minute checks), or the checker stopped. Runbook: infra/README.md step 5."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.healthcheck.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 2
  datapoints_to_alarm = 2
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]
}
