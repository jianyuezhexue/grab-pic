group "default" {
  targets = ["web", "face"]
}

target "web" {
  context    = "grab-pic-web"
  platforms  = ["linux/amd64"]
  tags       = ["harbor.buildingblock.top/devtron/grabpic-web:casdoor-1"]
  cache-from = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-web:casdoor-1"]
  args       = { BUILDKIT_INLINE_CACHE = "1" }
}

target "face" {
  context    = "ai-face-worker"
  platforms  = ["linux/amd64"]
  tags       = ["harbor.buildingblock.top/devtron/grabpic-face:oss-1"]
  cache-from = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-face:oss-1"]
  args       = { BUILDKIT_INLINE_CACHE = "1" }
}