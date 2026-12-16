output "instance_id" {
  value = aws_instance.web.id
}

output "instance_arn" {
  value = aws_instance.web.arn
}

output "backup_bucket" {
  value = aws_s3_bucket.backups.bucket
}

output "events_bucket" {
  value = aws_s3_bucket.events.bucket
}

output "ssm_log_group" {
  value = aws_cloudwatch_log_group.ssm.name
}

output "github_deploy_role_arn" {
  value = aws_iam_role.github_deploy.arn
}

output "alerts_topic_arn" {
  value = aws_sns_topic.alerts.arn
}

output "healthcheck_function_name" {
  value = aws_lambda_function.healthcheck.function_name
}

output "jobcheck_function_name" {
  value = aws_lambda_function.jobcheck.function_name
}
