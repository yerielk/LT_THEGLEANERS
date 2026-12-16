# Daily-job alert: a Lambda runs at 05:00 KST, checks that the 04:00 DB backup and the 04:10 event
# export left their files in S3, and emails the alerts topic through SNS when any is missing.
# Design: docs/superpowers/specs/2026-12-16-jobcheck-alert-design.md
data "archive_file" "jobcheck" {
  type        = "zip"
  source_dir  = "${path.module}/jobcheck"
  excludes    = ["index.d.mts"]
  output_path = "${path.module}/.build/jobcheck.zip"
}

data "aws_iam_policy_document" "jobcheck_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "jobcheck" {
  name               = "lecta-jobcheck"
  assume_role_policy = data.aws_iam_policy_document.jobcheck_assume.json
}

data "aws_iam_policy_document" "jobcheck" {
  statement {
    sid     = "WriteLogs"
    actions = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [
      aws_cloudwatch_log_group.jobcheck.arn,
      "${aws_cloudwatch_log_group.jobcheck.arn}:*",
    ]
  }

  statement {
    sid       = "ListJobBuckets"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.backups.arn, aws_s3_bucket.events.arn]
  }

  statement {
    sid       = "PublishAlerts"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.alerts.arn]
  }
}

resource "aws_iam_role_policy" "jobcheck" {
  name   = "lecta-jobcheck"
  role   = aws_iam_role.jobcheck.id
  policy = data.aws_iam_policy_document.jobcheck.json
}

resource "aws_cloudwatch_log_group" "jobcheck" {
  name              = "/aws/lambda/lecta-jobcheck"
  retention_in_days = 14
}

resource "aws_lambda_function" "jobcheck" {
  function_name    = "lecta-jobcheck"
  role             = aws_iam_role.jobcheck.arn
  runtime          = "nodejs24.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  memory_size      = 256
  timeout          = 30
  filename         = data.archive_file.jobcheck.output_path
  source_code_hash = data.archive_file.jobcheck.output_base64sha256

  environment {
    variables = {
      BACKUP_BUCKET    = aws_s3_bucket.backups.bucket
      EVENTS_BUCKET    = aws_s3_bucket.events.bucket
      ALERTS_TOPIC_ARN = aws_sns_topic.alerts.arn
    }
  }

  depends_on = [
    aws_cloudwatch_log_group.jobcheck,
    aws_iam_role_policy.jobcheck,
  ]
}

# Missing files are reported by SNS, not by failing; an error here means the check itself broke.
# One run a day, so no automatic retries.
resource "aws_lambda_function_event_invoke_config" "jobcheck" {
  function_name          = aws_lambda_function.jobcheck.function_name
  maximum_retry_attempts = 0
}

resource "aws_scheduler_schedule" "jobcheck" {
  name                         = "lecta-jobcheck"
  schedule_expression          = "cron(0 5 * * ? *)"
  schedule_expression_timezone = "Asia/Seoul"

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_lambda_function.jobcheck.arn
    role_arn = aws_iam_role.scheduler.arn
  }
}

# One daily run, so a day with no error data is healthy.
resource "aws_cloudwatch_metric_alarm" "jobcheck_broken" {
  alarm_name          = "lecta-jobcheck-broken"
  alarm_description   = "The daily job checker lecta-jobcheck failed to run, so missing backups would go unnoticed. Runbook: infra/README.md step 7."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.jobcheck.function_name }
  statistic           = "Sum"
  period              = 86400
  evaluation_periods  = 1
  datapoints_to_alarm = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
