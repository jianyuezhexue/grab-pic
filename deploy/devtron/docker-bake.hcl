variable "NEXT_PUBLIC_TURNSTILE_SITE_KEY" { default = "" }

group "default" {
  targets = ["web", "face", "garment"]
}

target "web" {
  context    = "grab-pic-web"
  platforms  = ["linux/amd64"]
  tags       = ["harbor.buildingblock.top/devtron/grabpic-web:latest"]
  cache-from = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-web:latest"]
  args       = { BUILDKIT_INLINE_CACHE = "1", NEXT_PUBLIC_TURNSTILE_SITE_KEY = NEXT_PUBLIC_TURNSTILE_SITE_KEY }
}

target "face" {
  context    = "ai-face-worker"
  platforms  = ["linux/amd64"]
  tags       = ["harbor.buildingblock.top/devtron/grabpic-face:latest"]
  cache-from = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-face:latest"]
  args       = { BUILDKIT_INLINE_CACHE = "1" }
}

target "garment" {
  context   = "ai-garment-worker"
  platforms = ["linux/amd64"]
  tags      = ["harbor.buildingblock.top/devtron/grabpic-garment:moda-v1"]
}
