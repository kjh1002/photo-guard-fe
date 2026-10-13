// postinstall: MediaPipe WASM을 자체 오리진(public/mediapipe/wasm)에서 서빙하기 위해 복사한다 (런타임 CDN 사용 안 함)
import { cpSync } from 'node:fs'
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe/wasm', { recursive: true })
