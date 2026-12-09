group "default" {
  targets = ["web", "face"]
}

target "web" {
  context   = "grab-pic-web"
  platforms = ["linux/amd64"]
  tags      = ["harbor.buildingblock.top/devtron/grabpic-web:casdoor-1"]
  cache-from = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-web:buildcache"]
  cache-to   = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-web:buildcache,mode=max"]
}

target "face" {
  context   = "ai-face-worker"
  platforms = ["linux/amd64"]
  tags      = ["harbor.buildingblock.top/devtron/grabpic-face:oss-1"]
  cache-from = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-face:buildcache"]
  cache-to   = ["type=registry,ref=harbor.buildingblock.top/devtron/grabpic-face:buildcache,mode=max"]
}
