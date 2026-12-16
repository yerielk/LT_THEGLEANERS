# Daily NDJSON.gz exports of the event tables (deploy/export-events.sh). The server may only put objects here.
# Design: docs/superpowers/specs/2026-12-16-event-export-design.md
resource "aws_s3_bucket" "events" {
  bucket = "lecta-events-478715310167"

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_versioning" "events" {
  bucket = aws_s3_bucket.events.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "events" {
  bucket = aws_s3_bucket.events.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "events" {
  bucket = aws_s3_bucket.events.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "events" {
  bucket = aws_s3_bucket.events.id

  rule {
    id     = "expire-old-versions"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }

  # Lifecycle rules need versioning settled first.
  depends_on = [aws_s3_bucket_versioning.events]
}
