#!/usr/bin/env sh
# MediaPipe Face Detector 모델 두 개(BlazeFace, Apache-2.0)를 public/models/ 에 내려받고 SHA-256 으로 검증한다.
#   blaze_face_full_range_sparse.tflite — 1차 탐지(전체 이미지 + 타일)
#   blaze_face_short_range.tflite       — 2차 재검증(후보를 2배로 잘라 키운 크롭)
# 출처: https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector#models
# full-range(…/blaze_face_full_range.tflite) 등 다른 조합과의 비교는 src/editor/README.md '성능' 절.
# 임시 파일에 받아 해시가 맞을 때만 public/models/ 로 옮긴다 — 불일치한 파일이 서빙 경로에 남지 않게.
set -eu
cd "$(dirname "$0")/.."
tmp=""
trap 'rm -f "$tmp"' EXIT
fetch() { # <저장소 안 경로> <sha256>
  file=$(basename "$1")
  tmp=$(mktemp)
  curl -fsSL "https://storage.googleapis.com/mediapipe-models/face_detector/$1" -o "$tmp"
  if ! echo "$2  $tmp" | shasum -a 256 -c - >/dev/null 2>&1; then
    echo "SHA-256 불일치: $1 (받은 파일은 버림)" >&2
    exit 1
  fi
  chmod 644 "$tmp"
  mv "$tmp" "public/models/$file"
  echo "ok  public/models/$file"
}
fetch blaze_face_full_range/float16/latest/blaze_face_full_range_sparse.tflite 2c3728e6da56f21e21a320433396fb06d40d9088f2247c05e5635a688d45dfe1
fetch blaze_face_short_range/float16/latest/blaze_face_short_range.tflite b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f
ls -l public/models/*.tflite
