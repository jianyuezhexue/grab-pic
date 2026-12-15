variable "NEXT_PUBLIC_TURNSTILE_SITE_KEY" { default = "" }

variable "HF_ENDPOINT" { default = "https://hf-mirror.com" }

group "default" {
  targets = ["web", "face", "garment", "bib"]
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
  args      = { HF_ENDPOINT = HF_ENDPOINT, BUILDKIT_INLINE_CACHE = "1" }
  cache-from = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-garment:moda-v1"]
  platforms = ["linux/amd64"]
  tags      = ["harbor.buildingblock.top/devtron/grabpic-garment:moda-v1"]
}

target "bib" {
  context = "ai-bib-worker"
  platforms = ["linux/amd64"]
  tags = ["harbor.buildingblock.top/devtron/grabpic-bib:v1"]
}
