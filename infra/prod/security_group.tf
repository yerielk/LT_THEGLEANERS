# name and description must stay exactly as created: changing either replaces the group.
resource "aws_security_group" "web" {
  name        = "launch-wizard-3"
  description = "launch-wizard-3 created 2026-10-31T06:31:37.976Z"
  vpc_id      = "vpc-05cb107718f43d772"
  # Rules are separate resources below. Do not add ingress or egress blocks here.
}

resource "aws_vpc_security_group_ingress_rule" "http" {
  security_group_id = aws_security_group.web.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
}

resource "aws_vpc_security_group_ingress_rule" "https" {
  security_group_id = aws_security_group.web.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

# SSH stays open until deploys run over SSM (infra/README.md, 4단계).
resource "aws_vpc_security_group_ingress_rule" "ssh_anywhere" {
  security_group_id = aws_security_group.web.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
}

resource "aws_vpc_security_group_ingress_rule" "ssh_current_network" {
  security_group_id = aws_security_group.web.id
  description       = "ssh-current-network"
  cidr_ipv4         = "147.47.156.106/32"
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
}

resource "aws_vpc_security_group_ingress_rule" "ssh_2026_11_08" {
  security_group_id = aws_security_group.web.id
  description       = "ssh-2026-11-08"
  cidr_ipv4         = "112.187.154.161/32"
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
}

resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = aws_security_group.web.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}
