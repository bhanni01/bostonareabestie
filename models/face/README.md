# Face check models

The two ONNX models behind the photo and selfie check (`src/lib/server/face/`). Both come from the
[OpenCV Zoo](https://github.com/opencv/opencv_zoo) and allow commercial use. They run on CPU through
`onnxruntime-node` and reach the Vercel bundle through `outputFileTracingIncludes` in `next.config.ts`.

| File | Job | License | Bytes | SHA-256 |
| --- | --- | --- | --- | --- |
| `face_detection_yunet_2023mar.onnx` | YuNet: finds faces and 5 landmarks | MIT | 232,589 | `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` |
| `face_recognition_sface_2021dec_int8.onnx` | SFace (int8): 128-number embedding per face | Apache-2.0 | 9,896,933 | `2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a` |

Sources:

- https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx
- https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/face_recognition_sface/face_recognition_sface_2021dec_int8.onnx

Check a download:

```bash
shasum -a 256 models/face/*.onnx
```

If you swap a model, rerun `npm run face:eval` and recalibrate the bands in
`src/lib/server/face/bands.ts`. Scores from one model mean nothing for another.
