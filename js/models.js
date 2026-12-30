// The caries models of the menu beside "Guide". Read by the page (host.js) and by the analysis (worker.js).
// file / stage = names in the folder models/ (without .onnx). An option stays grey until its files are there.
// hidden = not in the menu, but a second visit can still use it when the first visit did.
// thr = marking threshold chosen on the validation photos. cam = the file also makes a Grad-CAM picture.
globalThis.CARIES_MODELS = {
  mnv3:        { label: 'mnv3', name: 'U-Net MobileNetV3-Small (distilled)', file: 'lesion_cam', thr: 0.45, cam: true },
  mnv4:        { label: 'mnv4', name: 'U-Net MobileNetV4-Small (distilled from UPerNet and SegFormer)', file: 'mnv4', thr: 0.35 },
  convnex:     { label: 'convnext', name: 'UPerNet ConvNeXtV2-Nano (distilled from UPerNet and SegFormer)', file: 'convnex', thr: 0.35 },
  convnexcomb: { label: 'convnextcomb', hidden: true, name: 'UPerNet ConvNeXtV2-Nano for the outline, ConvNeXt-Tiny for the stage', file: 'convnex', stage: 'convnex_stage', thr: 0.35 },
};
// The model of a new visitor. mnv3 is used when the files of this one are missing.
globalThis.DEFAULT_MODEL = 'convnex';
