variable "alert_email" {
  type        = string
  description = "Email that receives site-down alerts. Set in terraform.tfvars, which git ignores."
}

variable "health_url" {
  type        = string
  description = "URL the health check Lambda requests every 5 minutes."
  default     = "https://15-165-169-171.sslip.io/api/health"
}
