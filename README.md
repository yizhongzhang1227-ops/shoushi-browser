# 守时 · 遮面停留与大件提示

[打开互动网站](https://yizhongzhang1227-ops.github.io/shoushi-browser/) · [模型与引用](https://yizhongzhang1227-ops.github.io/shoushi-browser/references.html) · [运行文件校验](SHA256SUMS)

基于 1.2.0 的公开浏览器实现。仅在设备本地处理获准使用的静态图片。演练使用程序绘制的抽象几何和明确标记的预设数据，未引入真实视频流、真实监控、评审图像或身份资料。控制台操作与识别结果都须人工确认。

## 准备和运行

从公开仓库下载 main 分支，在本目录执行 `python3 -m http.server 8080 --bind 127.0.0.1`，再从同一台电脑打开 `http://127.0.0.1:8080/`。文件齐备可断网运行。建议使用桌面 Chrome 或 Edge，8 GB 内存。浏览器需支持 WebAssembly SIMD、Web Worker、OffscreenCanvas 和 Web Crypto。第一次分析从同一站点读取权重，校验 SHA-256 后在本机推理。网络和硬件会影响耗时。无需账号、API 密钥、数据库或外部推理服务。

界面与运行规则采用原生 HTML、CSS、JavaScript。在 engine.js 中使用 ONNX Runtime Web 1.22.0 单线程 WASM。权重与运行时分别保留上游许可，见 models/ 与 runtime/。YOLOX-S 解码复用潮尺 MIT 代码。浏览器端仅保留当次会话，导出不含原始图像或文件名。

## 区域定位 · YOLOX-S [1, 2]

OpenCV Zoo · object_detection_yolox_2022nov.onnx · 48b10fa505aeb51fbd127fc60a5c660040e823b7 · Apache-2.0。只定位人体候选区域，优先分析分数与面积乘积最高的六个可用框，远景和其他位置请人工检查。

## 局部对照 · TinyCLIP-ViT-8M-16-Text-3M-YFCC15M [3, 4]

wkcn · a2a8c6eaa2549ad66eb7c31b85022bf58273a26c · MIT。网页沿用本题从原模型导出的 FP32 视觉编码器和固定文本向量 objects.onnx。以十五组固定文本对照遮面物体、常见局部遮挡与包裹。按多区域相似度、表面与位置规则给出提示。

## 运行与使用边界

原版 rules.js 以同机位的重叠位置而非身份接续，至少三张且达到门槛才提示持续遮面，重复、跳时和位置改变会中断。大件为单张提示。仅看可见物体，不给衣着风格、民族或宗教贴标签。

## 与桌面版的区别

手动开启的时段只对当前标签页有效。默认关闭，刷新或到期关闭。公共版没有后台值守，也不使用桌面版跨窗口授权。

## 数据与演练

界面中的几何示意由程序直接绘制，数值为规则演练输入，不作为识别证据。选择获许可的静态图片后，ONNX Runtime Web 1.22.0 通过 WebAssembly 在本机执行。开发阶段的图像生成工具只用于离线测试，底层权重版本未披露。公网版不含测试图、实拍图或评审视频。

## 人工复核

禁止使用真实监控或未经授权的材料。不做人脸识别、身份判断或自动处置。导出仅包含结构化记录，使用后请妥善保管。

## 引用

1. [Ge 等，YOLOX: Exceeding YOLO Series in 2021](https://arxiv.org/abs/2107.08430)
2. [OpenCV Zoo · YOLOX-S 模型、许可及修订](https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/object_detection_yolox)
3. [Wu 等，TinyCLIP: CLIP Distillation via Affinity Mimicking and Weight Inheritance](https://arxiv.org/abs/2309.12314)
4. [wkcn · TinyCLIP 模型卡和权重修订](https://huggingface.co/wkcn/TinyCLIP-ViT-8M-16-Text-3M-YFCC15M/tree/a2a8c6eaa2549ad66eb7c31b85022bf58273a26c)
