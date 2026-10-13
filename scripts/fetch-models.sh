#!/usr/bin/env sh
# MediaPipe Face Detector 모델(BlazeFace short-range, Apache-2.0)을 public/models/ 에 내려받는다.
# 출처: https://ai.google.dev/edge/mediapipe/solutions/vision/face_detector#models
set -eu
cd "$(dirname "$0")/.."
URL="https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite"
curl -fsSL "$URL" -o public/models/blaze_face_short_range.tflite
ls -l public/models/blaze_face_short_range.tflite
