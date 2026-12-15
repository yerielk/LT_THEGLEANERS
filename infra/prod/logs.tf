# Output of commands sent over SSM Run Command (deploy/ssm-run.sh).
resource "aws_cloudwatch_log_group" "ssm" {
  name              = "/lecta/ssm"
  retention_in_days = 14
}
