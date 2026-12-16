# Images are built by GitHub Actions (.github/workflows/deploy.yml); the server only pulls them.
locals {
  ecr_repositories = toset(["web", "mcp"])
}

resource "aws_ecr_repository" "app" {
  for_each = local.ecr_repositories

  name                 = "lecta-${each.key}"
  image_tag_mutability = "IMMUTABLE" # tags are commit SHAs; a pushed tag never changes

  image_scanning_configuration {
    scan_on_push = true
  }
}

# Old images cost storage, so keep the last 10 (enough to roll back).
resource "aws_ecr_lifecycle_policy" "app" {
  for_each = aws_ecr_repository.app

  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 10 images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 10
      }
      action = { type = "expire" }
    }]
  })
}
