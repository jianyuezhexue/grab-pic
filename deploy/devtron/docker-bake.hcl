group "default" {
  targets = ["web", "face"]
}

target "web" {
  context   = "grab-pic-web"
  platforms = ["linux/amd64"]
  tags      = ["harbor.buildingblock.top/devtron/grabpic-web:casdoor-1"]
}

target "face" {
  context   = "ai-face-worker"
  platforms = ["linux/amd64"]
  tags      = ["harbor.buildingblock.top/devtron/grabpic-face:oss-1"]
}
