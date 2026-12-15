# Resources that existed before Terraform (created in the console). See infra/README.md, 1단계.

import {
  to = aws_instance.web
  id = "i-019341bc049beddda"
}

import {
  to = aws_eip.web
  id = "eipalloc-005fe6c5cf37c243e"
}

import {
  to = aws_security_group.web
  id = "sg-0e003003d3757fa37"
}

import {
  to = aws_vpc_security_group_ingress_rule.http
  id = "sgr-0dffec23c3dec7a95"
}

import {
  to = aws_vpc_security_group_ingress_rule.https
  id = "sgr-0b309278e5bd3c400"
}

import {
  to = aws_vpc_security_group_ingress_rule.ssh_anywhere
  id = "sgr-01c4fe19bcd53a24b"
}

import {
  to = aws_vpc_security_group_ingress_rule.ssh_current_network
  id = "sgr-05859f4b157f5622c"
}

import {
  to = aws_vpc_security_group_ingress_rule.ssh_2026_11_08
  id = "sgr-0c9915854c44e53cf"
}

import {
  to = aws_vpc_security_group_egress_rule.all
  id = "sgr-0aa6e070ff4c5ce62"
}
