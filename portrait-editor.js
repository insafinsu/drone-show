(() => {
  "use strict";

  const stage = document.getElementById("photo-editor");
  const panel = document.querySelector(".editor-panel");
  const preview = document.getElementById("editor-preview");
  const PREVIEW_WIDTH = preview.width;
  const PREVIEW_HEIGHT = preview.height;
  const PREVIEW_DPR = Math.min(2, window.devicePixelRatio || 1);
  preview.width = Math.round(PREVIEW_WIDTH * PREVIEW_DPR);
  preview.height = Math.round(PREVIEW_HEIGHT * PREVIEW_DPR);
  const view = preview.getContext("2d");
  view.setTransform(PREVIEW_DPR, 0, 0, PREVIEW_DPR, 0, 0);
  const status = document.getElementById("editor-status");
  const faceHint = document.getElementById("editor-face-hint");
  const badge = document.getElementById("preview-badge");
  const controls = document.getElementById("editor-controls");
  const previewActions = document.getElementById("editor-preview-actions");
  const processing = document.getElementById("processing");
  const processingMessage = document.getElementById("processing-message");
  const $ = id => document.getElementById(id);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const MAX_IMAGE_EDGE = 1080;
  const DEVICE_IMAGE_EDGE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ? 840 : MAX_IMAGE_EDGE;
  const DEFAULT_CROP_FRAME = { x: 340, y: 210, width: 310, height: 388 };
  const cropFrame = { ...DEFAULT_CROP_FRAME };
  const FACE_BOUNDARY_INDICES = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109];
  const FEATURE_INDICES = {
    outline: [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109,10],
    leftEye: [33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246,468,469,470,471,472],
    rightEye: [362,382,381,380,374,373,390,249,263,466,388,387,386,385,384,398,473,474,475,476,477],
    leftBrow: [70,63,105,66,107,55,65,52,53,46],
    rightBrow: [336,296,334,293,300,285,295,282,283,276],
    nose: [1,2,4,5,6,19,45,48,64,94,97,98,115,122,168,195,197,220,275,278,294,327,326,344,351],
    lips: [61,146,91,181,84,17,314,405,321,375,291,308,324,318,402,317,14,87,178,88,95,78,191,80,81,82,13,312,311,310,415,308],
    jaw: [234,93,132,58,172,136,150,149,176,148,152,377,400,378,379,365,397,288,361,323,454]
  };
  const FEATURE_KIND = {
    outline: "outline", leftEye: "eye", rightEye: "eye", leftBrow: "brow",
    rightBrow: "brow", nose: "nose", lips: "lips", jaw: "jaw"
  };

  let sourceCanvas = document.createElement("canvas");
  let orientedCanvas = document.createElement("canvas");
  let orientedWidth = 0, orientedHeight = 0, baseScale = 1;
  let panX = 0, panY = 0, zoom = 1, rotation = 0, brightness = 1, contrast = 1;
  let faceResults = [], selectedFace = -1, removeBackground = false, fullImageMode = true;
  let vision = null, fileset = null, faceLandmarker = null, imageSegmenter = null, visionPromise = null;
  let callbacks = null, previewMode = false, cropMode = true, pointerAction = null;
  let density = 2400, processingNow = false, editorSession = 0;

  function setStatus(message) {
    status.textContent = message;
  }

  function showProcessing(message) {
    processingMessage.textContent = message;
    processing.hidden = false;
  }

  function hideProcessing() {
    processing.hidden = true;
  }

  function drawSourceCanvas(image) {
    const imageWidth = image.naturalWidth || image.videoWidth || image.width;
    const imageHeight = image.naturalHeight || image.videoHeight || image.height;
    if (!imageWidth || !imageHeight) throw new Error("The selected image has no readable pixels.");
    const scale = Math.min(1, DEVICE_IMAGE_EDGE / Math.max(imageWidth, imageHeight));
    sourceCanvas.width = Math.max(1, Math.round(imageWidth * scale));
    sourceCanvas.height = Math.max(1, Math.round(imageHeight * scale));
    const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
    sourceContext.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height);
    sourceContext.drawImage(image, 0, 0, sourceCanvas.width, sourceCanvas.height);
    return sourceContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  }

  function createOrientedCanvas() {
    const w = sourceCanvas.width, h = sourceCanvas.height;
    const quarterTurn = rotation % 2 !== 0;
    orientedWidth = quarterTurn ? h : w;
    orientedHeight = quarterTurn ? w : h;
    orientedCanvas.width = orientedWidth;
    orientedCanvas.height = orientedHeight;
    const context = orientedCanvas.getContext("2d", { willReadFrequently: true });
    context.clearRect(0, 0, orientedWidth, orientedHeight);
    if (rotation === 1) {
      context.translate(h, 0); context.rotate(Math.PI / 2);
    } else if (rotation === 2) {
      context.translate(w, h); context.rotate(Math.PI);
    } else if (rotation === 3) {
      context.translate(0, w); context.rotate(-Math.PI / 2);
    }
    context.drawImage(sourceCanvas, 0, 0);
    context.setTransform(1, 0, 0, 1, 0, 0);
    baseScale = Math.min((PREVIEW_WIDTH * .94) / orientedWidth, (PREVIEW_HEIGHT * .94) / orientedHeight);
  }

  function imageTransform() {
    const scale = baseScale * zoom;
    const width = orientedWidth * scale, height = orientedHeight * scale;
    return {
      scale, width, height,
      left: (PREVIEW_WIDTH - width) / 2 + panX,
      top: (PREVIEW_HEIGHT - height) / 2 + panY
    };
  }

  function fitCropFrameToImage() {
    const transform = imageTransform();
    cropFrame.width = transform.width;
    cropFrame.height = transform.height;
    cropFrame.x = transform.left + transform.width / 2;
    cropFrame.y = transform.top + transform.height / 2;
  }

  function updateModeUI() {
    const backgroundInput = $("edit-background");
    $("edit-mode").value = fullImageMode ? "full-image" : "portrait";
    backgroundInput.disabled = fullImageMode;
    if (fullImageMode) {
      removeBackground = false;
      backgroundInput.checked = false;
      badge.textContent = "FULL IMAGE · DRAG TO REPOSITION";
      faceHint.textContent = "Full Image keeps the entire crop and gives detected faces extra detail.";
    } else {
      backgroundInput.checked = removeBackground;
      badge.textContent = "DRAG TO REPOSITION · TAP A FACE";
      faceHint.textContent = "Choose a face to center the portrait crop. All processing stays on this device.";
    }
  }

  function orientedPointOnPreview(x, y) {
    const transform = imageTransform();
    return { x: transform.left + x * transform.scale, y: transform.top + y * transform.scale };
  }

  function pointOnPreview(nx, ny) {
    const w = sourceCanvas.width, h = sourceCanvas.height;
    let x = nx * w, y = ny * h;
    if (rotation === 1) return orientedPointOnPreview(h - y, x);
    if (rotation === 2) return orientedPointOnPreview(w - x, h - y);
    if (rotation === 3) return orientedPointOnPreview(y, w - x);
    return orientedPointOnPreview(x, y);
  }

  function previewBounds(face) {
    const points = FACE_BOUNDARY_INDICES.map(index => face.landmarks[index])
      .filter(Boolean)
      .map(point => pointOnPreview(point.x, point.y));
    if (!points.length) return { left: 0, top: 0, right: 0, bottom: 0 };
    return {
      left: Math.min(...points.map(point => point.x)),
      top: Math.min(...points.map(point => point.y)),
      right: Math.max(...points.map(point => point.x)),
      bottom: Math.max(...points.map(point => point.y))
    };
  }

  function drawEditor() {
    if (previewMode && callbacks && callbacks.drawDronePreview) {
      view.save();
      view.setTransform(1, 0, 0, 1, 0, 0);
      callbacks.drawDronePreview(preview);
      view.restore();
      return;
    }
    const w = PREVIEW_WIDTH, h = PREVIEW_HEIGHT;
    view.clearRect(0, 0, w, h);
    view.fillStyle = "#05060b";
    view.fillRect(0, 0, w, h);
    const transform = imageTransform();
    view.save();
    view.filter = `brightness(${brightness}) contrast(${contrast})`;
    view.drawImage(orientedCanvas, transform.left, transform.top, transform.width, transform.height);
    view.restore();

    const left = cropFrame.x - cropFrame.width / 2;
    const top = cropFrame.y - cropFrame.height / 2;
    if (cropMode) {
      view.fillStyle = "rgba(0,0,0,.53)";
      view.fillRect(0, 0, w, top);
      view.fillRect(0, top, left, cropFrame.height);
      view.fillRect(left + cropFrame.width, top, w - left - cropFrame.width, cropFrame.height);
      view.fillRect(0, top + cropFrame.height, w, h - top - cropFrame.height);
      view.strokeStyle = "rgba(255,215,170,.95)";
      view.lineWidth = 2;
      view.strokeRect(left, top, cropFrame.width, cropFrame.height);
      view.fillStyle = "rgba(255,215,170,.92)";
      const corner = 12;
      for (const [x, y, sx, sy] of [
        [left, top, 1, 1], [left + cropFrame.width, top, -1, 1],
        [left, top + cropFrame.height, 1, -1], [left + cropFrame.width, top + cropFrame.height, -1, -1]
      ]) {
        view.fillRect(x - (sx < 0 ? corner : 0), y - (sy < 0 ? corner : 0), corner, 2);
        view.fillRect(x - (sx < 0 ? 2 : 0), y - (sy < 0 ? corner : 0), 2, corner);
      }
      view.fillStyle = "#ffcc94";
      for (const [x, y] of [[left, top], [left + cropFrame.width, top], [left, top + cropFrame.height], [left + cropFrame.width, top + cropFrame.height]]) {
        view.fillRect(x - 4, y - 4, 8, 8);
      }
    }
    if (faceResults.length) {
      faceResults.forEach((face, index) => {
        const bounds = previewBounds(face);
        view.strokeStyle = index === selectedFace ? "#ffcc94" : "rgba(255,255,255,.55)";
        view.lineWidth = index === selectedFace ? 2.5 : 1.5;
        view.setLineDash(index === selectedFace ? [] : [5, 4]);
        view.strokeRect(bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top);
        view.setLineDash([]);
        view.fillStyle = index === selectedFace ? "#ffcc94" : "#fff";
        view.font = "600 12px system-ui, sans-serif";
        view.fillText(`Face ${index + 1}`, bounds.left + 5, Math.max(14, bounds.top - 6));
      });
    }
  }

  function clampDensity(value) {
    const n = Math.round(Number(value) / 100) * 100;
    return Math.max(2400, Math.min(10000, n));
  }

  function updateLabels() {
    $("zoom-value").value = `${zoom.toFixed(1)}×`;
    $("brightness-value").value = `${Math.round(brightness * 100)}%`;
    $("contrast-value").value = `${Math.round(contrast * 100)}%`;
    const label = density <= 3000 ? "Normal" : density < 8000 ? "High" : "Ultra HD";
    $("density-value").value = `${label} · ${density.toLocaleString()}`;
    $("edit-zoom").value = String(zoom);
    $("edit-brightness").value = String(brightness);
    $("edit-contrast").value = String(contrast);
    $("edit-density").value = String(density);
  }

  async function loadVision() {
    if (visionPromise) return visionPromise;
    visionPromise = (async () => {
      const moduleUrl = new URL("vendor/mediapipe/vision_bundle.mjs", document.baseURI).href;
      vision = await import(moduleUrl);
      const wasmPath = new URL("vendor/mediapipe/wasm/", document.baseURI).href;
      fileset = await vision.FilesetResolver.forVisionTasks(wasmPath);
      const modelUrl = new URL("vendor/mediapipe/models/face_landmarker.task", document.baseURI).href;
      faceLandmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelUrl },
        runningMode: "IMAGE",
        numFaces: 8,
        minFaceDetectionConfidence: .35,
        minFacePresenceConfidence: .35,
        minTrackingConfidence: .35,
        outputFaceBlendshapes: false
      });
      return true;
    })().catch(error => {
      console.warn("Local MediaPipe face tools are unavailable; using the built-in portrait fallback.", error);
      visionPromise = null;
      return false;
    });
    return visionPromise;
  }

  async function findFaces() {
    faceResults = [];
    if (!faceLandmarker) return;
    try {
      const detected = faceLandmarker.detect(sourceCanvas);
      faceResults = (detected.faceLandmarks || []).map(landmarks => {
        let minX = 1, minY = 1, maxX = 0, maxY = 0;
        for (const point of landmarks) {
          minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
          maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
        }
        return { landmarks, box: { x: minX, y: minY, width: maxX - minX, height: maxY - minY } };
      }).filter(face => face.box.width > .008 && face.box.height > .008)
        .sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height);
      selectedFace = faceResults.length === 1 ? 0 : -1;
    } catch (error) {
      console.warn("Face landmark detection failed; the built-in face estimator will be used.", error);
      faceResults = [];
    }
  }

  function autoFrameSelectedFace() {
    if (selectedFace < 0 || !faceResults[selectedFace]) return;
    const face = faceResults[selectedFace];
    const box = previewBounds(face);
    const faceWidth = Math.max(1, box.right - box.left);
    const desiredZoom = cropFrame.width / (faceWidth * 3.6);
    zoom = Math.max(.8, Math.min(3, desiredZoom));
    panX = 0;
    panY = 0;
    let updated = previewBounds(face);
    const targetX = cropFrame.x;
    const targetY = cropFrame.y - (updated.bottom - updated.top) * .55;
    panX += targetX - (updated.left + updated.right) / 2;
    panY += targetY - (updated.top + updated.bottom) / 2;
    updateLabels();
    drawEditor();
  }

  function resetEditor() {
    zoom = 1; rotation = 0; panX = 0; panY = 0; brightness = 1; contrast = 1;
    density = 2400; removeBackground = false; fullImageMode = true; cropMode = true;
    selectedFace = faceResults.length === 1 ? 0 : -1;
    createOrientedCanvas();
    fitCropFrameToImage();
    updateModeUI();
    updateLabels();
    drawEditor();
  }

  function rotatePhoto(direction) {
    rotation = (rotation + direction + 4) % 4;
    createOrientedCanvas();
    if (fullImageMode) fitCropFrameToImage();
    else if (selectedFace >= 0) autoFrameSelectedFace();
    drawEditor();
  }

  function showEditor() {
    stage.classList.add("is-open");
    stage.setAttribute("aria-hidden", "false");
    controls.hidden = true;
    $("editor-close").focus();
    panel.scrollTop = 0;
    previewMode = false;
    $("editor-preview-actions").hidden = true;
    $("editor-controls").hidden = false;
    $("editor-generate").textContent = "Generate Drone Show";
    updateModeUI();
  }

  function closeEditor() {
    editorSession++;
    processingNow = false;
    controls.hidden = false;
    $("photo-button").focus();
    stage.classList.remove("is-open");
    stage.setAttribute("aria-hidden", "true");
    hideProcessing();
    previewMode = false;
  }

  function makeFeaturePoints(face, cropRect, outputCanvas) {
    if (!face) return [];
    const points = [];
    const addIndices = (indices, kind) => {
      for (const index of indices) {
        const mark = face.landmarks[index];
        if (!mark) continue;
        const oriented = pointOnPreview(mark.x, mark.y);
        const x = (oriented.x - cropRect.left) / cropRect.width * outputCanvas.width;
        const y = (oriented.y - cropRect.top) / cropRect.height * outputCanvas.height;
        if (x >= 0 && y >= 0 && x < outputCanvas.width && y < outputCanvas.height) points.push({ x, y, kind });
      }
    };
    for (const [group, indices] of Object.entries(FEATURE_INDICES)) addIndices(indices, FEATURE_KIND[group]);
    return points;
  }

  function faceBoundsForImage(face, cropRect, outputCanvas) {
    if (!face) return null;
    const points = FACE_BOUNDARY_INDICES.map(index => face.landmarks[index])
      .filter(Boolean)
      .map(mark => pointOnPreview(mark.x, mark.y));
    if (points.length < 8) return null;
    const xs = points.map(point => (point.x - cropRect.left) / cropRect.width * outputCanvas.width);
    const ys = points.map(point => (point.y - cropRect.top) / cropRect.height * outputCanvas.height);
    const x = Math.min(...xs), y = Math.min(...ys), right = Math.max(...xs), bottom = Math.max(...ys);
    return { x, y, width: right - x, height: bottom - y };
  }

  async function createSegmenter() {
    if (!vision || !fileset) return null;
    if (imageSegmenter) return imageSegmenter;
    const modelUrl = new URL("vendor/mediapipe/models/selfie_multiclass_256x256.tflite", document.baseURI).href;
    imageSegmenter = await vision.ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl },
      runningMode: "IMAGE",
      outputCategoryMask: true,
      outputConfidenceMasks: true
    });
    return imageSegmenter;
  }

  function runSegmentation(imageCanvas) {
    return new Promise((resolve, reject) => {
      try {
        imageSegmenter.segment(imageCanvas, result => {
          try {
            const mask = result.categoryMask;
            if (!mask) throw new Error("The person segmentation model returned no category mask.");
            const categories = new Uint8Array(mask.getAsUint8Array());
            const confidences = (result.confidenceMasks || []).map(item => new Float32Array(item.getAsFloat32Array()));
            resolve({ width: mask.width, height: mask.height, categories, confidences });
          } catch (error) {
            reject(error);
          } finally {
            result.close();
          }
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function applyPersonMask(canvas, masks, faceBounds) {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const categories = masks.categories;
    const confidenceMasks = masks.confidences;
    for (let y = 0; y < canvas.height; y++) {
      const maskY = Math.min(masks.height - 1, Math.floor(y * masks.height / canvas.height));
      for (let x = 0; x < canvas.width; x++) {
        const maskX = Math.min(masks.width - 1, Math.floor(x * masks.width / canvas.width));
        const maskIndex = maskY * masks.width + maskX;
        const category = categories[maskIndex];
        const pixelIndex = (y * canvas.width + x) * 4;
        if (category === 0) {
          image.data[pixelIndex + 3] = 0;
        } else if (category === 5 && (!faceBounds ||
          x < faceBounds.x - faceBounds.width * .14 ||
          x > faceBounds.x + faceBounds.width * 1.14 ||
          y < faceBounds.y - faceBounds.height * .14 ||
          y > faceBounds.y + faceBounds.height * 1.14)) {
          image.data[pixelIndex + 3] = 0;
        } else if (confidenceMasks[category]) {
          const confidence = confidenceMasks[category][maskIndex];
          image.data[pixelIndex + 3] = Math.round(255 * Math.max(0, Math.min(1, (confidence - .08) / .55)));
        } else {
          image.data[pixelIndex + 3] = 0;
        }
      }
    }
    context.putImageData(image, 0, 0);
  }

  async function processCrop() {
    const cropWidth = cropFrame.width, cropHeight = cropFrame.height;
    const cropLeft = cropFrame.x - cropWidth / 2, cropTop = cropFrame.y - cropHeight / 2;
    const factor = Math.min(1, MAX_IMAGE_EDGE / Math.max(cropWidth, cropHeight));
    const output = document.createElement("canvas");
    output.width = Math.max(1, Math.round(cropWidth * factor));
    output.height = Math.max(1, Math.round(cropHeight * factor));
    const context = output.getContext("2d", { willReadFrequently: true });
    const transform = imageTransform();
    context.filter = `brightness(${brightness}) contrast(${contrast})`;
    context.drawImage(
      orientedCanvas,
      (transform.left - cropLeft) * factor,
      (transform.top - cropTop) * factor,
      transform.width * factor,
      transform.height * factor
    );
    context.filter = "none";

    const selected = selectedFace >= 0 ? faceResults[selectedFace] : null;
    const featureFaces = fullImageMode ? faceResults : selected ? [selected] : [];
    const cropBounds = { left: cropLeft, top: cropTop, width: cropWidth, height: cropHeight };
    const faceBounds = faceBoundsForImage(selected, cropBounds, output);
    let segmentationAvailable = false, segmentationError = false;
    if (!fullImageMode && removeBackground && (!vision || !fileset)) segmentationError = true;
    if (!fullImageMode && removeBackground && vision && fileset) {
      try {
        setStatus("Running local person segmentation…");
        await createSegmenter();
        const masks = await runSegmentation(output);
        applyPersonMask(output, masks, faceBounds);
        segmentationAvailable = true;
      } catch (error) {
        console.warn("Local person segmentation failed; the existing background remover will be used.", error);
        setStatus("AI segmentation unavailable; using the built-in background remover.");
        segmentationError = true;
      }
    }

    return {
      canvas: output,
      faceBounds,
      featurePoints: featureFaces.flatMap(face => makeFeaturePoints(face, cropBounds, output)),
      fullImage: fullImageMode,
      removeBackground: !fullImageMode && removeBackground,
      segmentationApplied: segmentationAvailable,
      segmentationError,
      density
    };
  }

  async function generate() {
    if (processingNow || previewMode) return;
    processingNow = true;
    const session = editorSession;
    $("editor-generate").disabled = true;
    $("editor-generate").textContent = "Processing…";
    showProcessing("Preparing your portrait on this device…");
    try {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (visionPromise) await visionPromise;
      if (session !== editorSession) return;
      const result = await processCrop();
      if (session !== editorSession) return;
      if (callbacks && callbacks.onGenerate) await callbacks.onGenerate(result);
      if (session !== editorSession) return;
      previewMode = true;
      controls.hidden = true;
      previewActions.hidden = false;
      $("editor-controls").hidden = true;
      badge.textContent = "DRONE PREVIEW · DOTS ONLY";
      faceHint.textContent = "This is a live preview of the drone portrait. Adjust the image if you want to change it.";
      setStatus(result.fullImage
        ? "Full Image ready. The entire crop and all photo details are included."
        : result.backgroundFallback
        ? "Portrait ready. Background separation was uncertain, so a soft portrait crop was used."
        : result.segmentationError
          ? "Portrait ready. Local AI background removal was unavailable; the built-in remover was used."
          : "Your portrait is ready. Start the show when you are happy with the preview.");
      drawEditor();
    } catch (error) {
      console.error("Could not prepare the drone portrait:", error);
      setStatus(error.message || "Could not prepare this image. Try resetting the crop or choosing another photo.");
    } finally {
      if (session === editorSession) {
        hideProcessing();
        processingNow = false;
        $("editor-generate").disabled = false;
        $("editor-generate").textContent = "Generate Drone Show";
      }
    }
  }

  function open(image, handlers) {
    const session = ++editorSession;
    processingNow = false;
    callbacks = handlers || {};
    previewMode = false;
    selectedFace = -1;
    faceResults = [];
    pointerAction = null;
    panX = 0; panY = 0; zoom = 1; rotation = 0; brightness = 1; contrast = 1; density = 2400;
    removeBackground = false; fullImageMode = true; cropMode = true;
    $("editor-controls").hidden = false;
    previewActions.hidden = true;
    showEditor();
    try {
      const imageData = drawSourceCanvas(image);
      createOrientedCanvas();
      fitCropFrameToImage();
      updateLabels();
      drawEditor();
      setStatus("Loading bundled face landmarks and detecting faces…");
      faceHint.textContent = "The image and AI models stay on this device.";
      if (imageData.data.some((value, index) => index % 4 === 3 && value < 255)) {
        faceHint.textContent = "Transparent pixels are preserved. Tap a face to set the portrait crop.";
      }
      showProcessing("Loading local face-landmark model…");
      requestAnimationFrame(async () => {
        try {
          const ready = await loadVision();
          if (session !== editorSession) return;
          if (ready) {
            await findFaces();
            if (session !== editorSession) return;
            if (faceResults.length) {
              if (!fullImageMode && selectedFace >= 0) autoFrameSelectedFace();
              setStatus(faceResults.length === 1
                ? "1 face found and selected."
                : `${faceResults.length} faces found. Tap a highlighted face to select it.`);
              faceHint.textContent = fullImageMode
                ? "Full Image keeps the whole crop and gives detected faces extra detail. Tap a face to select it."
                : faceResults.length > 1
                  ? "Multiple faces detected. Tap the face you want, drag to move the photo, or adjust the crop corners."
                  : "Face landmarks detected and selected. Drag the photo, resize crop corners, then generate your drone preview.";
            } else {
              setStatus("No clear face detected. You can manually position the crop or continue.");
              faceHint.textContent = fullImageMode
                ? "Full Image keeps the entire crop even when no face is detected."
                : "No face was detected by the local model; use zoom and drag to frame the person.";
            }
          } else {
            setStatus("Local AI model could not start. The built-in face and background fallbacks are ready.");
            faceHint.textContent = "AI files are bundled locally. If loading fails, use the manual crop and fallback detection.";
          }
          drawEditor();
        } catch (error) {
          console.error("Photo editor setup failed:", error);
          setStatus("Could not analyze the photo. You can still crop it and use the built-in fallback.");
        } finally {
          if (session === editorSession) hideProcessing();
        }
      });
    } catch (error) {
      hideProcessing();
      setStatus(error.message || "This image could not be opened.");
    }
  }

  function pointerCoordinates(event) {
    const rect = preview.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: (event.clientX - rect.left) * PREVIEW_WIDTH / rect.width,
      y: (event.clientY - rect.top) * PREVIEW_HEIGHT / rect.height
    };
  }

  function faceIndexAt(point) {
    let nearest = -1, nearestDistance = Infinity;
    faceResults.forEach((face, index) => {
      const polygon = FACE_BOUNDARY_INDICES.map(id => face.landmarks[id])
        .filter(Boolean)
        .map(mark => pointOnPreview(mark.x, mark.y));
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const a = polygon[i], b = polygon[j];
        if ((a.y > point.y) !== (b.y > point.y) &&
          point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
      }
      if (!inside) return;
      const bounds = previewBounds(face);
      const distance = Math.hypot(point.x - (bounds.left + bounds.right) / 2, point.y - (bounds.top + bounds.bottom) / 2);
      if (distance < nearestDistance) { nearest = index; nearestDistance = distance; }
    });
    return nearest;
  }

  function cropInteractionAt(point) {
    const left = cropFrame.x - cropFrame.width / 2;
    const right = cropFrame.x + cropFrame.width / 2;
    const top = cropFrame.y - cropFrame.height / 2;
    const bottom = cropFrame.y + cropFrame.height / 2;
    const handles = [
      ["nw", left, top], ["ne", right, top], ["sw", left, bottom], ["se", right, bottom]
    ];
    for (const [mode, x, y] of handles) {
      if (Math.hypot(point.x - x, point.y - y) <= 18) return { mode, left, right, top, bottom };
    }
    if (point.x >= left - 9 && point.x <= right + 9 && point.y >= top - 9 && point.y <= bottom + 9) {
      const nearHorizontalEdge = point.x >= left && point.x <= right &&
        (Math.abs(point.y - top) <= 10 || Math.abs(point.y - bottom) <= 10);
      const nearVerticalEdge = point.y >= top && point.y <= bottom &&
        (Math.abs(point.x - left) <= 10 || Math.abs(point.x - right) <= 10);
      if (nearHorizontalEdge || nearVerticalEdge) return { mode: "move", left, right, top, bottom };
    }
    return null;
  }

  function resizeCropFrame(action, point) {
    let { left, right, top, bottom } = action.frame;
    const dx = point.x - action.start.x, dy = point.y - action.start.y;
    const mode = action.mode;
    const minWidth = 120, minHeight = 100, padding = 4;
    if (mode === "move") {
      const x = clamp((left + right) / 2 + dx, cropFrame.width / 2 + padding, PREVIEW_WIDTH - cropFrame.width / 2 - padding);
      const y = clamp((top + bottom) / 2 + dy, cropFrame.height / 2 + padding, PREVIEW_HEIGHT - cropFrame.height / 2 - padding);
      cropFrame.x = x;
      cropFrame.y = y;
      return;
    }
    if (mode.includes("w")) left = clamp(left + dx, padding, right - minWidth);
    if (mode.includes("e")) right = clamp(right + dx, left + minWidth, PREVIEW_WIDTH - padding);
    if (mode.includes("n")) top = clamp(top + dy, padding, bottom - minHeight);
    if (mode.includes("s")) bottom = clamp(bottom + dy, top + minHeight, PREVIEW_HEIGHT - padding);
    cropFrame.x = (left + right) / 2;
    cropFrame.y = (top + bottom) / 2;
    cropFrame.width = right - left;
    cropFrame.height = bottom - top;
  }

  function finishPointer(event, cancelled) {
    const action = pointerAction;
    if (!action || action.pointerId !== event.pointerId) return;
    pointerAction = null;
    if (!cancelled && action.mode === "pending" && !action.moved && action.faceIndex >= 0) {
      selectedFace = action.faceIndex;
      setStatus(`Face ${selectedFace + 1} selected. Generate a drone preview when the crop looks right.`);
      drawEditor();
    }
    if (preview.hasPointerCapture(event.pointerId)) preview.releasePointerCapture(event.pointerId);
  }

  preview.addEventListener("pointerdown", event => {
    if (previewMode || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    const point = pointerCoordinates(event);
    preview.setPointerCapture(event.pointerId);
    const crop = cropMode ? cropInteractionAt(point) : null;
    pointerAction = crop
      ? { pointerId: event.pointerId, mode: crop.mode, frame: crop, start: point, moved: false }
      : { pointerId: event.pointerId, mode: "pending", start: point, last: point, moved: false, faceIndex: faceIndexAt(point) };
  });
  preview.addEventListener("pointermove", event => {
    const action = pointerAction;
    if (!action || action.pointerId !== event.pointerId || previewMode) return;
    event.preventDefault();
    const point = pointerCoordinates(event);
    if (action.mode === "pending" && Math.hypot(point.x - action.start.x, point.y - action.start.y) > 4) {
      action.mode = "pan";
      action.moved = true;
    }
    if (action.mode === "pan") {
      panX += point.x - action.last.x;
      panY += point.y - action.last.y;
      action.last = point;
    } else if (action.mode === "move" || ["nw", "ne", "sw", "se"].includes(action.mode)) {
      resizeCropFrame(action, point);
      action.moved = true;
    }
    drawEditor();
  });
  preview.addEventListener("pointerup", event => finishPointer(event, false));
  preview.addEventListener("pointercancel", event => finishPointer(event, true));
  preview.addEventListener("lostpointercapture", event => {
    if (pointerAction && pointerAction.pointerId === event.pointerId) pointerAction = null;
  });

  $("edit-zoom").addEventListener("input", event => { zoom = Number(event.target.value); updateLabels(); drawEditor(); });
  $("zoom-in").addEventListener("click", () => { zoom = Math.min(3, zoom + .15); updateLabels(); drawEditor(); });
  $("zoom-out").addEventListener("click", () => { zoom = Math.max(.8, zoom - .15); updateLabels(); drawEditor(); });
  $("edit-brightness").addEventListener("input", event => { brightness = Number(event.target.value); updateLabels(); drawEditor(); });
  $("edit-contrast").addEventListener("input", event => { contrast = Number(event.target.value); updateLabels(); drawEditor(); });
  $("edit-density").addEventListener("input", event => { density = clampDensity(event.target.value); updateLabels(); });
  $("edit-background").addEventListener("change", event => { removeBackground = event.target.checked; });
  $("edit-mode").addEventListener("change", event => {
    fullImageMode = event.target.value === "full-image";
    zoom = 1; panX = 0; panY = 0;
    if (fullImageMode) {
      removeBackground = false;
      fitCropFrameToImage();
    } else {
      removeBackground = true;
      Object.assign(cropFrame, DEFAULT_CROP_FRAME);
      if (selectedFace >= 0) autoFrameSelectedFace();
    }
    updateModeUI();
    drawEditor();
  });
  $("rotate-left").addEventListener("click", () => rotatePhoto(-1));
  $("rotate-right").addEventListener("click", () => rotatePhoto(1));
  $("editor-reset").addEventListener("click", resetEditor);
  $("editor-generate").addEventListener("click", generate);
  $("editor-adjust").addEventListener("click", () => {
    previewMode = false;
    previewActions.hidden = true;
    $("editor-controls").hidden = false;
    updateModeUI();
    setStatus("Adjust your crop and settings, then generate another preview.");
    drawEditor();
  });
  $("editor-start").addEventListener("click", () => {
    closeEditor();
    if (callbacks && callbacks.onStart) callbacks.onStart();
  });
  $("editor-close").addEventListener("click", () => {
    closeEditor();
    if (callbacks && callbacks.onCancel) callbacks.onCancel();
  });
  stage.addEventListener("pointerdown", event => {
    if (event.target === stage.querySelector(".editor-backdrop")) {
      closeEditor();
      if (callbacks && callbacks.onCancel) callbacks.onCancel();
    }
  });
  panel.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeEditor();
      if (callbacks && callbacks.onCancel) callbacks.onCancel();
    }
  });

  window.PortraitEditor = {
    open,
    close: closeEditor,
    getDensity: () => density,
    getEditing: () => stage.classList.contains("is-open")
  };
})();
