group "default" {
  targets = ["web", "face"]
}

target "web" {
  context    = "grab-pic-web"
  platforms  = ["linux/amd64"]
  tags       = ["harbor.buildingblock.top/devtron/grabpic-web:latest"]
  cache-from = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-web:latest"]
  args       = { BUILDKIT_INLINE_CACHE = "1" }
}

target "face" {
  context    = "ai-face-worker"
  platforms  = ["linux/amd64"]
  tags       = ["harbor.buildingblock.top/devtron/grabpic-face:latest"]
  cache-from = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-face:latest"]
  args       = { BUILDKIT_INLINE_CACHE = "1" }
}
