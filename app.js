const OCR_ZONES = [
  { key: "header", label: "Encabezado", x: 0.0, y: 0.0, w: 1.0, h: 0.24 },
  { key: "center", label: "Bloque central", x: 0.0, y: 0.22, w: 1.0, h: 0.4 },
  { key: "destTel", label: "Destinatario/Telefono", x: 0.0, y: 0.45, w: 1.0, h: 0.35 },
  { key: "descTotal", label: "Descripcion/Total", x: 0.0, y: 0.68, w: 1.0, h: 0.32 },
  { key: "full", label: "Comprobante completo", x: 0.0, y: 0.0, w: 1.0, h: 1.0 },
];

const FIELD_LABEL_CANDIDATES = {
  destinatario: ["DESTINATARIO", "DESTINATARO", "DESTNATARIO", "DESTINATAR10", "DESTINATARI0"],
  telefono: ["TELEFONO", "TELFONO", "TELEF0NO", "TELEFONO", "TEL"],
  guia: ["GUIA", "GU1A", "GULA", "GUTA", "GUA"],
  fechaGuia: ["FECHA GUIA", "FECHA DE GUIA", "FECHA GU1A", "FECHA GUTA"],
  descripcion: ["DESCRIPCION", "DESCRlPCION", "DESCRIPCION CANTIDAD MONTO"],
  total: ["TOTAL", "T0TAL", "TOTAI", "TO TAL"],
};

const FIELD_ZONE_PRIORITY = {
  destinatario: ["destTel", "center", "full"],
  telefono: ["destTel", "center", "full"],
  guia: ["center", "header", "full"],
  fechaGuia: ["center", "header", "full"],
  descripcion: ["descTotal", "center", "full"],
  total: ["descTotal", "full", "center"],
};

const state = {
  files: [],
  records: [],
  worker: null,
  processing: false,
  cvReady: false,
  cvPromise: null,
  progress: {
    done: 0,
    total: 0,
    current: 0,
  },
  ocrPhase: {
    zoneIndex: 0,
    zoneCount: 1,
  },
  cropEditor: {
    fileId: null,
    sourceCanvas: null,
    points: [],
    scale: 1,
    activePoint: -1,
  },
};

const refs = {
  dropZone: document.getElementById("dropZone"),
  fileInput: document.getElementById("fileInput"),
  selectFilesBtn: document.getElementById("selectFilesBtn"),
  previewGrid: document.getElementById("previewGrid"),
  processBtn: document.getElementById("processBtn"),
  clearBtn: document.getElementById("clearBtn"),
  copyDestBtn: document.getElementById("copyDestBtn"),
  copyDestTelBtn: document.getElementById("copyDestTelBtn"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  exportXlsxBtn: document.getElementById("exportXlsxBtn"),
  contrastInput: document.getElementById("contrastInput"),
  contrastValue: document.getElementById("contrastValue"),
  filterStatus: document.getElementById("filterStatus"),
  counterSummary: document.getElementById("counterSummary"),
  progressText: document.getElementById("progressText"),
  progressPercent: document.getElementById("progressPercent"),
  progressBar: document.getElementById("progressBar"),
  libStatus: document.getElementById("libStatus"),
  resultsBody: document.getElementById("resultsBody"),
  ocrModal: document.getElementById("ocrModal"),
  closeModalBtn: document.getElementById("closeModalBtn"),
  ocrTextContent: document.getElementById("ocrTextContent"),
  cropModal: document.getElementById("cropModal"),
  closeCropModalBtn: document.getElementById("closeCropModalBtn"),
  cropCanvas: document.getElementById("cropCanvas"),
  saveCropBtn: document.getElementById("saveCropBtn"),
  saveCropAndReprocessBtn: document.getElementById("saveCropAndReprocessBtn"),
};

init();

function init() {
  refs.selectFilesBtn.addEventListener("click", () => refs.fileInput.click());
  refs.fileInput.addEventListener("change", (event) => {
    addFiles(Array.from(event.target.files || []));
    refs.fileInput.value = "";
  });

  refs.dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();
    refs.dropZone.classList.add("dragover");
  });
  refs.dropZone.addEventListener("dragleave", () => refs.dropZone.classList.remove("dragover"));
  refs.dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    refs.dropZone.classList.remove("dragover");
    addFiles(Array.from(event.dataTransfer?.files || []));
  });

  refs.contrastInput.addEventListener("input", () => {
    refs.contrastValue.textContent = `${(Number(refs.contrastInput.value) / 100).toFixed(2)}x`;
  });

  refs.processBtn.addEventListener("click", processBatch);
  refs.clearBtn.addEventListener("click", clearAll);
  refs.copyDestBtn.addEventListener("click", () => copyData("destinatarios"));
  refs.copyDestTelBtn.addEventListener("click", () => copyData("destinatariosTelefonos"));
  refs.exportCsvBtn.addEventListener("click", exportCsv);
  refs.exportXlsxBtn.addEventListener("click", exportXlsx);
  refs.filterStatus.addEventListener("change", renderResultsTable);

  refs.resultsBody.addEventListener("input", handleTableEdit);
  refs.resultsBody.addEventListener("change", handleTableEdit);
  refs.resultsBody.addEventListener("click", handleTableActions);

  refs.closeModalBtn.addEventListener("click", closeOcrModal);
  refs.ocrModal.addEventListener("click", (event) => {
    if (event.target === refs.ocrModal) closeOcrModal();
  });

  refs.closeCropModalBtn.addEventListener("click", closeCropModal);
  refs.cropModal.addEventListener("click", (event) => {
    if (event.target === refs.cropModal) closeCropModal();
  });
  refs.saveCropBtn.addEventListener("click", () => saveManualCrop(false));
  refs.saveCropAndReprocessBtn.addEventListener("click", () => saveManualCrop(true));

  refs.cropCanvas.addEventListener("pointerdown", onCropPointerDown);
  refs.cropCanvas.addEventListener("pointermove", onCropPointerMove);
  refs.cropCanvas.addEventListener("pointerup", onCropPointerUp);
  refs.cropCanvas.addEventListener("pointercancel", onCropPointerUp);
  refs.cropCanvas.addEventListener("pointerleave", onCropPointerUp);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeOcrModal();
      closeCropModal();
    }
  });

  waitForOpenCv().catch(() => {
    refs.libStatus.textContent =
      "OpenCV.js no cargo. Podras usar OCR basico y ajuste manual para recorte.";
  });

  if (window.Tesseract) {
    refs.libStatus.textContent = "Tesseract listo. Esperando OpenCV.js...";
  } else {
    refs.libStatus.textContent = "Error: no se encontro Tesseract.js";
  }

  renderPreview();
  renderResultsTable();
  updateCounters();
  updateActionStates();
}

function addFiles(files) {
  if (!files.length || state.processing) return;

  const knownKeys = new Set(state.files.map((item) => item.key));
  const accepted = files.filter((file) => file.type.startsWith("image/"));

  for (const file of accepted) {
    const key = `${file.name}_${file.size}_${file.lastModified}`;
    if (knownKeys.has(key)) continue;
    knownKeys.add(key);

    state.files.push({
      id: createId(),
      key,
      file,
      previewUrl: URL.createObjectURL(file),
      processedUrl: "",
      rotation: 0,
      autoCorners: null,
      manualCorners: null,
      detectSummary: "Pendiente",
      lastError: "",
    });
  }

  renderPreview();
  updateActionStates();
}

function removeFile(fileId) {
  if (state.processing) return;
  const index = state.files.findIndex((item) => item.id === fileId);
  if (index < 0) return;

  revokeUrlIfNeeded(state.files[index].previewUrl);
  revokeUrlIfNeeded(state.files[index].processedUrl);

  state.files.splice(index, 1);
  state.records = state.records.filter((record) => record.fileId !== fileId);

  renderPreview();
  renderResultsTable();
  updateCounters();
  updateActionStates();
}

function clearAll() {
  if (state.processing) return;

  for (const item of state.files) {
    revokeUrlIfNeeded(item.previewUrl);
    revokeUrlIfNeeded(item.processedUrl);
  }

  state.files = [];
  state.records = [];
  state.progress = { done: 0, total: 0, current: 0 };
  refs.progressText.textContent = "Sin procesamiento activo";

  updateProgressUI();
  renderPreview();
  renderResultsTable();
  updateCounters();
  updateActionStates();
}

function renderPreview() {
  if (!state.files.length) {
    refs.previewGrid.innerHTML = `<div class="text-center">No hay imagenes cargadas.</div>`;
    return;
  }

  refs.previewGrid.innerHTML = state.files
    .map((item) => {
      const correctedPanel = item.processedUrl
        ? `<img src="${item.processedUrl}" alt="Comprobante corregido" />`
        : `<div class="placeholder">Aun no hay recorte corregido</div>`;

      const detectionText = item.lastError
        ? `Error: ${escapeHtml(item.lastError)}`
        : `Deteccion: ${escapeHtml(item.detectSummary)}`;

      return `
      <article class="preview-card">
        <div class="preview-images">
          <div class="preview-slot">
            <span class="label">Original</span>
            <img src="${item.previewUrl}" alt="${escapeHtml(item.file.name)}" />
          </div>
          <div class="preview-slot">
            <span class="label">Recorte corregido</span>
            ${correctedPanel}
          </div>
        </div>

        <div class="preview-meta">
          <strong title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</strong>

          <div class="inline">
            <label for="rot-${item.id}">Rotacion:</label>
            <select id="rot-${item.id}" data-preview-action="rotation" data-id="${item.id}" ${
              state.processing ? "disabled" : ""
            }>
              ${[0, 90, 180, 270]
                .map((deg) => `<option value="${deg}" ${item.rotation === deg ? "selected" : ""}>${deg}°</option>`)
                .join("")}
            </select>
          </div>

          <div class="actions-row">
            <button class="btn btn-muted" data-preview-action="manual-crop" data-id="${item.id}" type="button" ${
              state.processing ? "disabled" : ""
            }>
              Ajustar recorte manual
            </button>
            <button class="btn btn-muted" data-preview-action="reprocess" data-id="${item.id}" type="button" ${
              state.processing ? "disabled" : ""
            }>
              Reprocesar
            </button>
            <button class="btn btn-danger" data-preview-action="remove" data-id="${item.id}" type="button" ${
              state.processing ? "disabled" : ""
            }>
              Eliminar
            </button>
          </div>

          <div class="detection-note">${detectionText}</div>
        </div>
      </article>
    `;
    })
    .join("");

  refs.previewGrid.querySelectorAll("[data-preview-action]").forEach((element) => {
    const action = element.dataset.previewAction;
    const fileId = element.dataset.id;

    if (action === "remove") {
      element.addEventListener("click", () => removeFile(fileId));
    } else if (action === "rotation") {
      element.addEventListener("change", () => updateRotation(fileId, element.value));
    } else if (action === "manual-crop") {
      element.addEventListener("click", () => openCropModal(fileId));
    } else if (action === "reprocess") {
      element.addEventListener("click", () => reprocessSingle(fileId));
    }
  });
}

function updateRotation(fileId, rotationValue) {
  const item = state.files.find((entry) => entry.id === fileId);
  if (!item) return;

  item.rotation = Number(rotationValue) || 0;
  item.autoCorners = null;
  item.manualCorners = null;
  item.detectSummary = "Pendiente (rotacion cambiada)";
}

async function processBatch() {
  if (!state.files.length || state.processing) return;

  if (!window.Tesseract || !window.XLSX) {
    alert("No se cargaron Tesseract.js o SheetJS.");
    return;
  }

  try {
    await waitForOpenCv();
  } catch (error) {
    refs.libStatus.textContent =
      "OpenCV.js no disponible. Se usara recorte de respaldo (puedes ajustar manualmente).";
  }

  state.processing = true;
  state.records = [];
  state.progress = {
    done: 0,
    total: state.files.length,
    current: 0,
  };

  updateActionStates();
  updateProgressUI();
  renderResultsTable();

  try {
    for (let i = 0; i < state.files.length; i += 1) {
      const item = state.files[i];
      refs.progressText.textContent = `Procesando ${i + 1}/${state.files.length}: ${item.file.name}`;
      state.progress.current = 0;
      updateProgressUI();

      const record = await processFileItem(item, i, state.files.length);
      state.records.push(record);

      state.progress.done += 1;
      state.progress.current = 0;
      updateProgressUI();
      renderResultsTable();
      updateCounters();
      renderPreview();
    }

    refs.progressText.textContent = `Completado: ${state.progress.done}/${state.progress.total}`;
  } finally {
    state.processing = false;
    updateProgressUI();
    updateActionStates();
    renderPreview();
    renderResultsTable();
    updateCounters();
  }
}

async function reprocessSingle(fileId) {
  const item = state.files.find((entry) => entry.id === fileId);
  if (!item || state.processing) return;

  if (!window.Tesseract || !window.XLSX) {
    alert("No se cargaron Tesseract.js o SheetJS.");
    return;
  }

  try {
    await waitForOpenCv();
  } catch (error) {
    refs.libStatus.textContent =
      "OpenCV.js no disponible. Se usara recorte de respaldo (puedes ajustar manualmente).";
  }

  state.processing = true;
  state.progress = {
    done: 0,
    total: 1,
    current: 0,
  };
  refs.progressText.textContent = `Reprocesando: ${item.file.name}`;

  updateActionStates();
  updateProgressUI();

  try {
    const newRecord = await processFileItem(item, 0, 1);
    const existingIndex = state.records.findIndex((record) => record.fileId === fileId);
    if (existingIndex >= 0) state.records[existingIndex] = newRecord;
    else state.records.push(newRecord);

    state.progress.done = 1;
    state.progress.current = 0;
    refs.progressText.textContent = `Reprocesado: ${item.file.name}`;
  } catch (error) {
    refs.progressText.textContent = `Error reprocesando: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    state.processing = false;
    updateProgressUI();
    updateActionStates();
    renderPreview();
    renderResultsTable();
    updateCounters();
  }
}

async function processFileItem(item, itemIndex, itemTotal) {
  try {
    const sourceCanvas = await getRotatedCanvas(item.file, item.rotation);

    const detection = detectDocument(item, sourceCanvas);
    item.autoCorners = detection.autoCorners;
    item.detectSummary = detection.summary;

    const correctedCanvas = warpDocument(sourceCanvas, detection.corners);
    const processedCanvas = preprocessForOcr(correctedCanvas, Number(refs.contrastInput.value) / 100);

    updateProcessedPreview(item, processedCanvas);

    const ocrResult = await runOcrByZones(processedCanvas, itemIndex, itemTotal);
    const parsed = parseMultienviosFields(ocrResult.byZone);
    const record = buildRecordFromParsed(item, parsed, ocrResult, detection);

    item.lastError = "";
    return record;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    item.lastError = msg;
    item.detectSummary = "Error de procesamiento";

    return {
      id: createId(),
      fileId: item.id,
      fileName: item.file.name,
      destinatario: "",
      telefono: "",
      guia: "",
      fechaGuia: "",
      descripcion: "",
      total: "",
      fieldConfidence: {
        destinatario: 0,
        telefono: 0,
        guia: 0,
        fechaGuia: 0,
        descripcion: 0,
        total: 0,
      },
      confidenceValue: 0,
      confidence: "0.0%",
      status: "Revisar",
      motivoRevision: "OCR debil; guia no detectada; destinatario incompleto",
      manualStatus: false,
      ocrText: `Error: ${msg}`,
    };
  }
}

function detectDocument(item, sourceCanvas) {
  const fallbackCorners = defaultDocumentCorners(sourceCanvas.width, sourceCanvas.height);

  if (Array.isArray(item.manualCorners) && item.manualCorners.length === 4) {
    return {
      corners: normalizeCorners(item.manualCorners, sourceCanvas.width, sourceCanvas.height),
      autoCorners: item.autoCorners || null,
      usedFallback: false,
      summary: "Manual",
    };
  }

  if (!state.cvReady || !window.cv || !window.cv.Mat) {
    return {
      corners: fallbackCorners,
      autoCorners: fallbackCorners,
      usedFallback: true,
      summary: "Respaldo (OpenCV no disponible)",
    };
  }

  let src = null;
  let gray = null;
  let blur = null;
  let edges = null;
  let kernel = null;
  let contours = null;
  let hierarchy = null;

  try {
    src = cv.imread(sourceCanvas);
    gray = new cv.Mat();
    blur = new cv.Mat();
    edges = new cv.Mat();

    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
    cv.GaussianBlur(gray, blur, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);
    cv.Canny(blur, edges, 60, 180, 3, false);

    kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
    cv.dilate(edges, edges, kernel);

    contours = new cv.MatVector();
    hierarchy = new cv.Mat();
    cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

    const imageArea = src.rows * src.cols;
    let best = null;

    for (let i = 0; i < contours.size(); i += 1) {
      const contour = contours.get(i);
      const area = cv.contourArea(contour, false);

      if (area < imageArea * 0.15) {
        contour.delete();
        continue;
      }

      const peri = cv.arcLength(contour, true);
      const approx = new cv.Mat();
      cv.approxPolyDP(contour, approx, 0.02 * peri, true);

      if (approx.rows === 4) {
        const points = approxToPoints(approx);
        const ordered = orderCorners(points);
        const polyArea = polygonArea(ordered);

        if (!best || polyArea > best.area) {
          best = { corners: ordered, area: polyArea };
        }
      }

      approx.delete();
      contour.delete();
    }

    if (best && best.area > imageArea * 0.18) {
      return {
        corners: normalizeCorners(best.corners, sourceCanvas.width, sourceCanvas.height),
        autoCorners: normalizeCorners(best.corners, sourceCanvas.width, sourceCanvas.height),
        usedFallback: false,
        summary: `Auto (${Math.round((best.area / imageArea) * 100)}% area)`,
      };
    }

    return {
      corners: fallbackCorners,
      autoCorners: fallbackCorners,
      usedFallback: true,
      summary: "Auto fallback (ajuste manual recomendado)",
    };
  } finally {
    safeDelete(src, gray, blur, edges, kernel, contours, hierarchy);
  }
}

function warpDocument(sourceCanvas, corners) {
  if (!state.cvReady || !window.cv || !window.cv.Mat) {
    return warpWithCanvasFallback(sourceCanvas, corners);
  }

  let src = null;
  let dst = null;
  let srcTri = null;
  let dstTri = null;
  let transform = null;

  try {
    const ordered = orderCorners(corners);

    const widthTop = distance(ordered[0], ordered[1]);
    const widthBottom = distance(ordered[3], ordered[2]);
    const heightLeft = distance(ordered[0], ordered[3]);
    const heightRight = distance(ordered[1], ordered[2]);

    let targetWidth = Math.max(350, Math.round(Math.max(widthTop, widthBottom)));
    let targetHeight = Math.max(500, Math.round(Math.max(heightLeft, heightRight)));

    if (targetWidth > 1800) {
      const ratio = 1800 / targetWidth;
      targetWidth = 1800;
      targetHeight = Math.max(500, Math.round(targetHeight * ratio));
    }

    src = cv.imread(sourceCanvas);

    srcTri = cv.matFromArray(4, 1, cv.CV_32FC2, [
      ordered[0].x,
      ordered[0].y,
      ordered[1].x,
      ordered[1].y,
      ordered[2].x,
      ordered[2].y,
      ordered[3].x,
      ordered[3].y,
    ]);

    dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, targetWidth - 1, 0, targetWidth - 1, targetHeight - 1, 0, targetHeight - 1]);

    transform = cv.getPerspectiveTransform(srcTri, dstTri);
    dst = new cv.Mat();

    cv.warpPerspective(
      src,
      dst,
      transform,
      new cv.Size(targetWidth, targetHeight),
      cv.INTER_LINEAR,
      cv.BORDER_REPLICATE,
      new cv.Scalar()
    );

    if (dst.cols > dst.rows * 1.15) {
      const rotated = new cv.Mat();
      cv.rotate(dst, rotated, cv.ROTATE_90_CLOCKWISE);
      dst.delete();
      dst = rotated;
    }

    const outCanvas = document.createElement("canvas");
    cv.imshow(outCanvas, dst);
    return outCanvas;
  } finally {
    safeDelete(src, dst, srcTri, dstTri, transform);
  }
}

function warpWithCanvasFallback(sourceCanvas, corners) {
  const ordered = orderCorners(corners);

  const minX = Math.max(0, Math.floor(Math.min(...ordered.map((point) => point.x))));
  const maxX = Math.min(sourceCanvas.width, Math.ceil(Math.max(...ordered.map((point) => point.x))));
  const minY = Math.max(0, Math.floor(Math.min(...ordered.map((point) => point.y))));
  const maxY = Math.min(sourceCanvas.height, Math.ceil(Math.max(...ordered.map((point) => point.y))));

  const width = Math.max(20, maxX - minX);
  const height = Math.max(20, maxY - minY);

  const outCanvas = document.createElement("canvas");
  outCanvas.width = width;
  outCanvas.height = height;
  const ctx = outCanvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(sourceCanvas, minX, minY, width, height, 0, 0, width, height);

  return outCanvas;
}

function preprocessForOcr(inputCanvas, contrast) {
  if (!state.cvReady || !window.cv || !window.cv.Mat) {
    return preprocessWithCanvasFallback(inputCanvas, contrast);
  }

  let src = null;
  let gray = null;
  let denoise = null;
  let contrasted = null;
  let sharpened = null;
  let thresholded = null;
  let cleaned = null;
  let resized = null;
  let kernel = null;
  let sharpenKernel = null;

  try {
    src = cv.imread(inputCanvas);
    gray = new cv.Mat();
    denoise = new cv.Mat();
    contrasted = new cv.Mat();
    sharpened = new cv.Mat();
    thresholded = new cv.Mat();
    cleaned = new cv.Mat();

    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY, 0);
    cv.bilateralFilter(gray, denoise, 7, 45, 45, cv.BORDER_DEFAULT);

    denoise.convertTo(contrasted, -1, contrast, 0);

    sharpenKernel = cv.matFromArray(3, 3, cv.CV_32F, [0, -1, 0, -1, 5, -1, 0, -1, 0]);
    cv.filter2D(contrasted, sharpened, cv.CV_8U, sharpenKernel);

    cv.adaptiveThreshold(
      sharpened,
      thresholded,
      255,
      cv.ADAPTIVE_THRESH_GAUSSIAN_C,
      cv.THRESH_BINARY,
      31,
      12
    );

    cv.medianBlur(thresholded, cleaned, 3);
    kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(2, 2));
    cv.morphologyEx(cleaned, cleaned, cv.MORPH_OPEN, kernel);

    let targetWidth = 1200;
    if (cleaned.cols >= 1100 && cleaned.cols <= 1400) targetWidth = cleaned.cols;

    const scale = targetWidth / cleaned.cols;
    const targetHeight = Math.max(400, Math.round(cleaned.rows * scale));
    resized = new cv.Mat();
    cv.resize(cleaned, resized, new cv.Size(targetWidth, targetHeight), 0, 0, cv.INTER_CUBIC);

    const outCanvas = document.createElement("canvas");
    cv.imshow(outCanvas, resized);
    return outCanvas;
  } finally {
    safeDelete(src, gray, denoise, contrasted, sharpened, thresholded, cleaned, resized, kernel, sharpenKernel);
  }
}

function preprocessWithCanvasFallback(inputCanvas, contrast) {
  const outCanvas = document.createElement("canvas");
  outCanvas.width = inputCanvas.width;
  outCanvas.height = inputCanvas.height;
  const ctx = outCanvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(inputCanvas, 0, 0);

  const imageData = ctx.getImageData(0, 0, outCanvas.width, outCanvas.height);
  const data = imageData.data;

  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const adjusted = clamp255((gray - 128) * contrast + 128);
    const value = adjusted > 140 ? 255 : 0;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }

  ctx.putImageData(imageData, 0, 0);

  const normalized = document.createElement("canvas");
  normalized.width = 1200;
  normalized.height = Math.max(400, Math.round((outCanvas.height / outCanvas.width) * 1200));

  const nctx = normalized.getContext("2d", { willReadFrequently: true });
  nctx.drawImage(outCanvas, 0, 0, normalized.width, normalized.height);

  return normalized;
}

async function runOcrByZones(processedCanvas, itemIndex, itemTotal) {
  const worker = await getWorker();

  const byZone = {};
  let confidenceSum = 0;

  for (let i = 0; i < OCR_ZONES.length; i += 1) {
    const zone = OCR_ZONES[i];
    state.ocrPhase.zoneIndex = i;
    state.ocrPhase.zoneCount = OCR_ZONES.length;

    const zoneCanvas = cropZoneFromCanvas(processedCanvas, zone);
    refs.progressText.textContent = `OCR ${itemIndex + 1}/${itemTotal}: ${zone.label}`;

    const result = await worker.recognize(zoneCanvas);

    byZone[zone.key] = {
      text: String(result?.data?.text || ""),
      confidence: Number(result?.data?.confidence || 0),
    };

    confidenceSum += byZone[zone.key].confidence;

    const baseProgress = (i + 1) / OCR_ZONES.length;
    state.progress.current = baseProgress;
    updateProgressUI();
  }

  const fullText = OCR_ZONES.map((zone) => `--- ${zone.label.toUpperCase()} ---\n${byZone[zone.key]?.text || ""}`)
    .join("\n\n")
    .trim();

  return {
    byZone,
    fullText,
    avgConfidence: confidenceSum / OCR_ZONES.length,
  };
}

function parseMultienviosFields(byZone) {
  const linesByZone = Object.fromEntries(
    Object.entries(byZone).map(([zoneKey, payload]) => [zoneKey, prepareLines(payload.text)])
  );

  const mergedLines = mergeAndDeduplicateLines([
    linesByZone.full || [],
    linesByZone.center || [],
    linesByZone.destTel || [],
    linesByZone.descTotal || [],
    linesByZone.header || [],
  ]);

  const extracted = {
    destinatario: extractFieldValue("destinatario", linesByZone, mergedLines, byZone),
    telefono: extractFieldValue("telefono", linesByZone, mergedLines, byZone),
    guia: extractFieldValue("guia", linesByZone, mergedLines, byZone),
    fechaGuia: extractFieldValue("fechaGuia", linesByZone, mergedLines, byZone),
    descripcion: extractDescription(linesByZone, mergedLines, byZone),
    total: extractTotal(linesByZone, mergedLines, byZone),
  };

  extracted.telefono.value = normalizePhone(extracted.telefono.value);
  extracted.guia.value = normalizeGuia(extracted.guia.value);
  extracted.fechaGuia.value = normalizeDateField(extracted.fechaGuia.value);
  extracted.descripcion.value = normalizeDescription(extracted.descripcion.value);
  extracted.total.value = normalizeAmount(extracted.total.value);

  return extracted;
}

function extractFieldValue(fieldKey, linesByZone, mergedLines, byZone) {
  const zones = FIELD_ZONE_PRIORITY[fieldKey] || ["full"];

  for (const zoneKey of zones) {
    const zoneLines = linesByZone[zoneKey] || [];
    const result = findLabeledFieldInLines(fieldKey, zoneLines);
    if (result.value) {
      return {
        value: result.value,
        confidence: estimateFieldConfidence(
          zoneConfidence(byZone, zoneKey),
          result.matchScore,
          qualityScore(fieldKey, result.value)
        ),
        source: `${zoneKey}:${result.matchType}`,
      };
    }
  }

  const fallback = findLabeledFieldInLines(fieldKey, mergedLines);
  if (fallback.value) {
    return {
      value: fallback.value,
      confidence: estimateFieldConfidence(
        zoneConfidence(byZone, "full"),
        fallback.matchScore * 0.9,
        qualityScore(fieldKey, fallback.value)
      ),
      source: `full:${fallback.matchType}`,
    };
  }

  return {
    value: "",
    confidence: 0,
    source: "none",
  };
}

function findLabeledFieldInLines(fieldKey, lines) {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (fieldKey === "telefono" && detectLabelMatch(line, "telefono") && detectLabelMatch(line, "remitente")) {
      continue;
    }

    if (fieldKey === "guia" && detectLabelMatch(line, "fechaGuia")) {
      continue;
    }

    const detection = detectLabelMatch(line, fieldKey);
    if (!detection) continue;

    let value = getValueAfterLabel(line, detection);
    value = removeTrailingLabels(value);

    if (!value || isLikelyLabelLine(value)) {
      value = nextNonLabelLine(lines, i + 1, 3);
    }

    value = sanitizeExtractedValue(value);
    if (!value) continue;

    return {
      value,
      matchScore: detection.score,
      matchType: detection.type,
    };
  }

  return { value: "", matchScore: 0, matchType: "none" };
}

function extractDescription(linesByZone, mergedLines, byZone) {
  const preferred = mergeAndDeduplicateLines([
    linesByZone.descTotal || [],
    linesByZone.center || [],
    linesByZone.full || [],
  ]);

  for (let i = 0; i < preferred.length; i += 1) {
    const line = preferred[i];
    const label = detectLabelMatch(line, "descripcion");
    if (!label) continue;

    let value = getValueAfterLabel(line, label);
    value = removeTrailingLabels(value);

    if (!value || isLikelyLabelLine(value)) {
      value = nextDescriptionLine(preferred, i + 1, 6);
    }

    value = normalizeDescription(value);
    if (!value) continue;

    return {
      value,
      confidence: estimateFieldConfidence(zoneConfidence(byZone, "descTotal"), label.score, qualityScore("descripcion", value)),
      source: "descTotal:label",
    };
  }

  const totalIdx = preferred.findIndex((line) => !!detectLabelMatch(line, "total"));
  if (totalIdx > 0) {
    for (let i = totalIdx - 1; i >= Math.max(0, totalIdx - 6); i -= 1) {
      const candidate = normalizeDescription(preferred[i]);
      if (!candidate || isLikelyLabelLine(candidate)) continue;
      return {
        value: candidate,
        confidence: estimateFieldConfidence(zoneConfidence(byZone, "descTotal"), 0.45, qualityScore("descripcion", candidate)),
        source: "descTotal:fallback",
      };
    }
  }

  return { value: "", confidence: 0, source: "none" };
}

function extractTotal(linesByZone, mergedLines, byZone) {
  const preferred = mergeAndDeduplicateLines([
    linesByZone.descTotal || [],
    linesByZone.full || [],
    mergedLines,
  ]);

  for (let i = 0; i < preferred.length; i += 1) {
    const line = preferred[i];
    const label = detectLabelMatch(line, "total");
    if (!label) continue;

    let amount = extractAmount(line);
    if (!amount && i + 1 < preferred.length) amount = extractAmount(preferred[i + 1]);

    if (amount) {
      return {
        value: amount,
        confidence: estimateFieldConfidence(zoneConfidence(byZone, "descTotal"), label.score, qualityScore("total", amount)),
        source: "descTotal:label",
      };
    }
  }

  const numbers = preferred
    .map((line) => extractAmount(line))
    .filter(Boolean)
    .map((amount) => ({
      amount,
      numeric: amountToNumber(amount),
    }))
    .filter((entry) => Number.isFinite(entry.numeric) && entry.numeric > 0);

  if (numbers.length) {
    const biggest = numbers.sort((a, b) => b.numeric - a.numeric)[0];
    return {
      value: biggest.amount,
      confidence: estimateFieldConfidence(zoneConfidence(byZone, "descTotal"), 0.45, qualityScore("total", biggest.amount)),
      source: "descTotal:largest-amount",
    };
  }

  return { value: "", confidence: 0, source: "none" };
}

function detectLabelMatch(line, fieldKey) {
  if (!line) return null;

  const fuzzyLine = normalizeForFuzzy(line);

  if (fieldKey === "remitente") {
    return fuzzyLine.includes("REMITENTE") ? { score: 1, type: "exact", candidate: "REMITENTE" } : null;
  }

  const candidates = FIELD_LABEL_CANDIDATES[fieldKey] || [];
  let best = null;

  for (const candidate of candidates) {
    const candidateFuzzy = normalizeForFuzzy(candidate);

    if (fuzzyLine.includes(candidateFuzzy)) {
      return {
        score: 1,
        type: "exact",
        candidate,
        words: candidateFuzzy.split(" ").filter(Boolean),
      };
    }

    const lineWords = fuzzyLine.split(" ").filter(Boolean);
    const candidateWords = candidateFuzzy.split(" ").filter(Boolean);
    const windowSize = candidateWords.length;

    if (!windowSize || lineWords.length < windowSize) continue;

    for (let i = 0; i <= lineWords.length - windowSize; i += 1) {
      const segment = lineWords.slice(i, i + windowSize).join(" ");
      const distanceValue = levenshtein(segment, candidateFuzzy);
      const maxLen = Math.max(segment.length, candidateFuzzy.length);
      const score = maxLen ? 1 - distanceValue / maxLen : 0;

      if (score >= 0.7 && (!best || score > best.score)) {
        best = {
          score,
          type: "fuzzy",
          candidate,
          words: candidateWords,
        };
      }
    }

    if (windowSize === 1) {
      for (const word of lineWords) {
        const distanceValue = levenshtein(word, candidateFuzzy);
        const maxLen = Math.max(word.length, candidateFuzzy.length);
        const score = maxLen ? 1 - distanceValue / maxLen : 0;

        if (score >= 0.66 && (!best || score > best.score)) {
          best = {
            score,
            type: "fuzzy",
            candidate,
            words: candidateWords,
          };
        }
      }
    }
  }

  return best;
}

function getValueAfterLabel(line, detection) {
  const valueByColon = line.split(":");
  if (valueByColon.length > 1) {
    return valueByColon.slice(1).join(":").trim();
  }

  const valueByDash = line.split("-");
  if (valueByDash.length > 1 && valueByDash[0].trim().length <= 24) {
    return valueByDash.slice(1).join("-").trim();
  }

  const tokens = line.trim().split(/\s+/);
  const drop = Math.min(tokens.length, Math.max(1, detection?.words?.length || 1));
  return tokens.slice(drop).join(" ").trim();
}

function nextNonLabelLine(lines, startIndex, maxLookAhead) {
  for (let i = startIndex; i < Math.min(lines.length, startIndex + maxLookAhead); i += 1) {
    const line = sanitizeExtractedValue(removeTrailingLabels(lines[i]));
    if (!line || isLikelyLabelLine(line)) continue;
    return line;
  }
  return "";
}

function nextDescriptionLine(lines, startIndex, maxLookAhead) {
  for (let i = startIndex; i < Math.min(lines.length, startIndex + maxLookAhead); i += 1) {
    const line = normalizeDescription(lines[i]);
    if (!line || isLikelyLabelLine(line)) continue;
    if (extractAmount(line)) continue;
    return line;
  }
  return "";
}

function isLikelyLabelLine(line) {
  const text = normalizeForFuzzy(line);
  if (!text) return true;

  const hardLabels = [
    "MULTIENVIOS",
    "PEDIDOS",
    "SUCURSAL",
    "ZONA",
    "FECHA GUIA",
    "GUIA",
    "CONDICION",
    "CLIENTE",
    "REMITENTE",
    "TELEFONO",
    "DESTINATARIO",
    "DIRECCION",
    "DESCRIPCION",
    "CANTIDAD",
    "MONTO",
    "TOTAL",
    "ACUSE",
    "FIRMA",
    "ACLARACION",
    "FECHAHORA",
  ];

  return hardLabels.some((label) => text.startsWith(label));
}

function removeTrailingLabels(value) {
  const labelsRegex =
    /\b(TELEFONO\s+REMITENTE|TELEFONO|DESTINATARIO|GUIA|FECHA\s+GUIA|CONDICION|CLIENTE|REMITENTE|DIRECCION|DESCRIPCION|TOTAL|FIRMA|ACLARACION)\b/;

  const index = String(value || "").search(labelsRegex);
  if (index > 0) return value.slice(0, index).trim();
  return String(value || "").trim();
}

function buildRecordFromParsed(item, parsed, ocrResult, detection) {
  const fieldConfidence = {
    destinatario: Math.round(parsed.destinatario.confidence || 0),
    telefono: Math.round(parsed.telefono.confidence || 0),
    guia: Math.round(parsed.guia.confidence || 0),
    fechaGuia: Math.round(parsed.fechaGuia.confidence || 0),
    descripcion: Math.round(parsed.descripcion.confidence || 0),
    total: Math.round(parsed.total.confidence || 0),
  };

  const confidenceValues = Object.values(fieldConfidence).filter((value) => value > 0);
  const base = confidenceValues.length ? average(confidenceValues) : 0;
  const blended = clamp(0, 99, Math.round(base * 0.7 + ocrResult.avgConfidence * 0.3));

  const record = {
    id: createId(),
    fileId: item.id,
    fileName: item.file.name,
    destinatario: parsed.destinatario.value,
    telefono: parsed.telefono.value,
    guia: parsed.guia.value,
    fechaGuia: parsed.fechaGuia.value,
    descripcion: parsed.descripcion.value,
    total: parsed.total.value,
    fieldConfidence,
    confidenceValue: blended,
    confidence: `${blended.toFixed(1)}%`,
    status: "Revisar",
    motivoRevision: "",
    manualStatus: false,
    ocrText: ocrResult.fullText,
    detectSummary: detection.summary,
  };

  applyReviewRules(record);

  if (detection.usedFallback && record.status === "OK") {
    record.status = "Revisar";
    record.motivoRevision = appendReviewReason(record.motivoRevision, "OCR debil");
  }

  return record;
}

function applyReviewRules(record) {
  const reasons = [];

  if (!validateDestinatario(record.destinatario).ok) {
    reasons.push("destinatario incompleto");
  }

  if (record.telefono && !validateTelefono(record.telefono).ok) {
    reasons.push("telefono dudoso");
  }

  if (!validateGuia(record.guia).ok) {
    reasons.push("guia no detectada");
  }

  const weakOcr =
    record.confidenceValue < 58 ||
    (record.fieldConfidence.destinatario || 0) < 62 ||
    (record.fieldConfidence.total || 0) < 45;

  if (weakOcr) {
    reasons.push("OCR debil");
  }

  const uniqueReasons = Array.from(new Set(reasons));
  record.motivoRevision = uniqueReasons.join("; ");
  record.status = uniqueReasons.length ? "Revisar" : "OK";
}

function appendReviewReason(currentReasons, reason) {
  const parts = String(currentReasons || "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);

  if (!parts.includes(reason)) parts.push(reason);
  return parts.join("; ");
}

function renderResultsTable() {
  const rows = getFilteredRecords();

  if (!rows.length) {
    refs.resultsBody.innerHTML = `<tr><td class="text-center" colspan="17">Sin resultados para mostrar.</td></tr>`;
    return;
  }

  refs.resultsBody.innerHTML = rows
    .map((record) => {
      const statusClass = record.status === "OK" ? "ok" : "revisar";

      return `
      <tr>
        <td title="${escapeHtml(record.fileName)}">${escapeHtml(record.fileName)}</td>
        <td>${editableInput(record.id, "destinatario", record.destinatario)}</td>
        <td>${confidenceChip(record.fieldConfidence.destinatario)}</td>
        <td>${editableInput(record.id, "telefono", record.telefono)}</td>
        <td>${confidenceChip(record.fieldConfidence.telefono)}</td>
        <td>${editableInput(record.id, "guia", record.guia)}</td>
        <td>${confidenceChip(record.fieldConfidence.guia)}</td>
        <td>${editableInput(record.id, "fechaGuia", record.fechaGuia)}</td>
        <td>${confidenceChip(record.fieldConfidence.fechaGuia)}</td>
        <td>${editableInput(record.id, "descripcion", record.descripcion)}</td>
        <td>${confidenceChip(record.fieldConfidence.descripcion)}</td>
        <td>${editableInput(record.id, "total", record.total)}</td>
        <td>${confidenceChip(record.fieldConfidence.total)}</td>
        <td>${confidenceChip(record.confidenceValue)}</td>
        <td>
          <select data-field="status" data-id="${record.id}" class="status-select ${statusClass}" ${
            state.processing ? "disabled" : ""
          }>
            <option value="OK" ${record.status === "OK" ? "selected" : ""}>OK</option>
            <option value="Revisar" ${record.status === "Revisar" ? "selected" : ""}>Revisar</option>
          </select>
        </td>
        <td>
          <textarea data-field="motivoRevision" data-id="${record.id}" ${state.processing ? "disabled" : ""}>${escapeHtml(
            record.motivoRevision || ""
          )}</textarea>
        </td>
        <td>
          <div class="actions-row">
            <button class="btn btn-muted small" data-action="open-ocr" data-id="${record.id}" type="button">Ver OCR</button>
            <button class="btn btn-muted small" data-action="manual-crop" data-id="${record.id}" type="button" ${
              state.processing ? "disabled" : ""
            }>Recorte</button>
            <button class="btn btn-muted small" data-action="reprocess" data-id="${record.id}" type="button" ${
              state.processing ? "disabled" : ""
            }>Reprocesar</button>
          </div>
        </td>
      </tr>
    `;
    })
    .join("");
}

function editableInput(recordId, field, value) {
  return `<input type="text" data-field="${field}" data-id="${recordId}" value="${escapeAttr(value || "")}" ${
    state.processing ? "disabled" : ""
  } />`;
}

function confidenceChip(value) {
  const numeric = Number(value || 0);
  const cls = numeric >= 65 ? "good" : "warn";
  return `<span class="cf ${cls}">${numeric.toFixed(0)}%</span>`;
}

function handleTableEdit(event) {
  const target = event.target;
  const recordId = target?.dataset?.id;
  const field = target?.dataset?.field;

  if (!recordId || !field) return;

  const record = state.records.find((entry) => entry.id === recordId);
  if (!record) return;

  const previousStatus = record.status;
  const value = String(target.value || "").trim();

  if (field === "status") {
    if (value === "OK") {
      const validName = validateDestinatario(record.destinatario).ok;
      if (!validName) {
        record.status = "Revisar";
        record.motivoRevision = appendReviewReason(record.motivoRevision, "destinatario incompleto");
        renderResultsTable();
        updateCounters();
        return;
      }

      record.status = "OK";
      record.motivoRevision = "";
      record.manualStatus = true;
    } else {
      record.status = "Revisar";
      if (!record.motivoRevision) record.motivoRevision = "revision manual";
      record.manualStatus = true;
    }
  } else if (field === "motivoRevision") {
    record.motivoRevision = value;
    if (value) record.status = "Revisar";
    else if (!record.manualStatus) applyReviewRules(record);
  } else {
    record[field] = value;

    if (!record.manualStatus) {
      applyReviewRules(record);
    } else if (record.status === "OK" && !validateDestinatario(record.destinatario).ok) {
      record.status = "Revisar";
      record.motivoRevision = appendReviewReason(record.motivoRevision, "destinatario incompleto");
    }
  }

  updateCounters();

  if (
    field === "status" ||
    field === "motivoRevision" ||
    refs.filterStatus.value !== "all" ||
    previousStatus !== record.status
  ) {
    renderResultsTable();
  }
}

function handleTableActions(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  const action = button.dataset.action;
  const recordId = button.dataset.id;
  const record = state.records.find((entry) => entry.id === recordId);
  if (!record) return;

  if (action === "open-ocr") {
    openOcrModal(record.ocrText || "");
  } else if (action === "manual-crop") {
    openCropModal(record.fileId);
  } else if (action === "reprocess") {
    reprocessSingle(record.fileId);
  }
}

async function openCropModal(fileId) {
  if (state.processing) return;

  const item = state.files.find((entry) => entry.id === fileId);
  if (!item) return;

  const sourceCanvas = await getRotatedCanvas(item.file, item.rotation);
  const points =
    clonePoints(item.manualCorners) || clonePoints(item.autoCorners) || defaultDocumentCorners(sourceCanvas.width, sourceCanvas.height);

  const maxWidth = 900;
  const maxHeight = 560;
  const scale = Math.min(maxWidth / sourceCanvas.width, maxHeight / sourceCanvas.height, 1);

  refs.cropCanvas.width = Math.max(10, Math.round(sourceCanvas.width * scale));
  refs.cropCanvas.height = Math.max(10, Math.round(sourceCanvas.height * scale));

  state.cropEditor = {
    fileId,
    sourceCanvas,
    points: normalizeCorners(points, sourceCanvas.width, sourceCanvas.height),
    scale,
    activePoint: -1,
  };

  drawCropEditor();
  refs.cropModal.classList.remove("hidden");
}

function closeCropModal() {
  refs.cropModal.classList.add("hidden");
  state.cropEditor = {
    fileId: null,
    sourceCanvas: null,
    points: [],
    scale: 1,
    activePoint: -1,
  };
}

function onCropPointerDown(event) {
  if (refs.cropModal.classList.contains("hidden")) return;

  const editor = state.cropEditor;
  if (!editor.sourceCanvas || !editor.points.length) return;

  const position = getCanvasPointerPosition(event, refs.cropCanvas);
  const sourcePoint = toSourcePoint(position, editor.scale);

  let closestIndex = -1;
  let closestDistance = Infinity;

  editor.points.forEach((point, index) => {
    const dist = distance(point, sourcePoint);
    if (dist < closestDistance) {
      closestDistance = dist;
      closestIndex = index;
    }
  });

  if (closestDistance <= 40 / editor.scale) {
    editor.activePoint = closestIndex;
    refs.cropCanvas.setPointerCapture(event.pointerId);
  }
}

function onCropPointerMove(event) {
  if (refs.cropModal.classList.contains("hidden")) return;

  const editor = state.cropEditor;
  if (editor.activePoint < 0) return;

  const position = getCanvasPointerPosition(event, refs.cropCanvas);
  const sourcePoint = toSourcePoint(position, editor.scale);

  const clamped = {
    x: clamp(0, editor.sourceCanvas.width - 1, sourcePoint.x),
    y: clamp(0, editor.sourceCanvas.height - 1, sourcePoint.y),
  };

  editor.points[editor.activePoint] = clamped;
  drawCropEditor();
}

function onCropPointerUp(event) {
  const editor = state.cropEditor;
  if (editor.activePoint >= 0) {
    editor.activePoint = -1;
    try {
      refs.cropCanvas.releasePointerCapture(event.pointerId);
    } catch (error) {
      // no-op
    }
  }
}

function drawCropEditor() {
  const editor = state.cropEditor;
  const ctx = refs.cropCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !editor.sourceCanvas) return;

  const drawW = refs.cropCanvas.width;
  const drawH = refs.cropCanvas.height;

  ctx.clearRect(0, 0, drawW, drawH);
  ctx.drawImage(editor.sourceCanvas, 0, 0, drawW, drawH);

  const displayPoints = editor.points.map((point) => ({
    x: point.x * editor.scale,
    y: point.y * editor.scale,
  }));

  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(displayPoints[0].x, displayPoints[0].y);
  for (let i = 1; i < displayPoints.length; i += 1) {
    ctx.lineTo(displayPoints[i].x, displayPoints[i].y);
  }
  ctx.closePath();
  ctx.stroke();

  ctx.fillStyle = "rgba(16, 185, 129, 0.18)";
  ctx.fill();

  displayPoints.forEach((point, index) => {
    ctx.beginPath();
    ctx.fillStyle = index === editor.activePoint ? "#0f8f6f" : "#ffffff";
    ctx.strokeStyle = "#0f8f6f";
    ctx.lineWidth = 2;
    ctx.arc(point.x, point.y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });
}

function saveManualCrop(reprocess) {
  const editor = state.cropEditor;
  if (!editor.fileId || !editor.points.length) return;

  const item = state.files.find((entry) => entry.id === editor.fileId);
  if (!item) return;

  item.manualCorners = normalizeCorners(editor.points, editor.sourceCanvas.width, editor.sourceCanvas.height);
  item.detectSummary = "Manual (guardado)";
  closeCropModal();
  renderPreview();

  if (reprocess) {
    reprocessSingle(item.id);
  }
}

function updateProcessedPreview(item, canvas) {
  revokeUrlIfNeeded(item.processedUrl);
  item.processedUrl = canvas.toDataURL("image/jpeg", 0.92);
}

function openOcrModal(text) {
  refs.ocrTextContent.textContent = text || "(Sin texto OCR)";
  refs.ocrModal.classList.remove("hidden");
}

function closeOcrModal() {
  refs.ocrModal.classList.add("hidden");
}

function getFilteredRecords() {
  const filter = refs.filterStatus.value;
  if (filter === "all") return state.records;
  if (filter === "ok") return state.records.filter((record) => record.status === "OK");
  return state.records.filter((record) => record.status === "Revisar");
}

function getRowsForOutput() {
  return getFilteredRecords().map((record) => ({
    "Nombre de archivo": record.fileName,
    Destinatario: record.destinatario,
    "Conf Destinatario": `${record.fieldConfidence.destinatario || 0}%`,
    Telefono: record.telefono,
    "Conf Telefono": `${record.fieldConfidence.telefono || 0}%`,
    Guia: record.guia,
    "Conf Guia": `${record.fieldConfidence.guia || 0}%`,
    "Fecha guia": record.fechaGuia,
    "Conf Fecha": `${record.fieldConfidence.fechaGuia || 0}%`,
    Descripcion: record.descripcion,
    "Conf Descripcion": `${record.fieldConfidence.descripcion || 0}%`,
    Total: record.total,
    "Conf Total": `${record.fieldConfidence.total || 0}%`,
    "Conf OCR": `${record.confidenceValue || 0}%`,
    Estado: record.status,
    "Motivo revision": record.motivoRevision,
  }));
}

function updateCounters() {
  const total = state.records.length;
  const revisar = state.records.filter((record) => record.status === "Revisar").length;
  refs.counterSummary.textContent = `Procesados: ${total} | Revisar: ${revisar}`;
}

function updateActionStates() {
  const hasFiles = state.files.length > 0;
  const hasRecords = state.records.length > 0;

  refs.processBtn.disabled = state.processing || !hasFiles;
  refs.clearBtn.disabled = state.processing || (!hasFiles && !hasRecords);
  refs.copyDestBtn.disabled = state.processing || !hasRecords;
  refs.copyDestTelBtn.disabled = state.processing || !hasRecords;
  refs.exportCsvBtn.disabled = state.processing || !hasRecords;
  refs.exportXlsxBtn.disabled = state.processing || !hasRecords;
}

function updateProgressUI() {
  const { done, total, current } = state.progress;
  const percent = total ? ((done + current) / total) * 100 : 0;
  const safePercent = clamp(0, 100, percent);

  refs.progressBar.style.width = `${safePercent.toFixed(2)}%`;
  refs.progressPercent.textContent = `${Math.round(safePercent)}%`;

  if (!state.processing && done === 0) {
    refs.progressText.textContent = "Sin procesamiento activo";
  }
}

async function copyData(mode) {
  const rows = getRowsForOutput();
  if (!rows.length) return;

  const content =
    mode === "destinatarios"
      ? rows.map((row) => row.Destinatario).filter(Boolean).join("\n")
      : rows
          .map((row) => `${row.Destinatario || ""}\t${row.Telefono || ""}`.trim())
          .filter(Boolean)
          .join("\n");

  if (!content) return;
  await copyToClipboard(content);
}

function exportCsv() {
  const rows = getRowsForOutput();
  if (!rows.length) return;

  const headers = Object.keys(rows[0]);
  const csvRows = [headers.join(",")];

  for (const row of rows) {
    const line = headers.map((header) => `"${String(row[header] || "").replace(/"/g, '""')}"`).join(",");
    csvRows.push(line);
  }

  const csvContent = `\uFEFF${csvRows.join("\n")}`;
  downloadTextFile(`multienvios-${todayStamp()}.csv`, csvContent, "text/csv;charset=utf-8;");
}

function exportXlsx() {
  const rows = getRowsForOutput();
  if (!rows.length) return;

  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, worksheet, "Comprobantes");
  XLSX.writeFile(workbook, `multienvios-${todayStamp()}.xlsx`);
}

function cropZoneFromCanvas(canvas, zone) {
  const x = Math.max(0, Math.floor(canvas.width * zone.x));
  const y = Math.max(0, Math.floor(canvas.height * zone.y));
  const w = Math.max(20, Math.floor(canvas.width * zone.w));
  const h = Math.max(20, Math.floor(canvas.height * zone.h));

  const width = Math.min(w, canvas.width - x);
  const height = Math.min(h, canvas.height - y);

  const zoneCanvas = document.createElement("canvas");
  zoneCanvas.width = width;
  zoneCanvas.height = height;

  const ctx = zoneCanvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(canvas, x, y, width, height, 0, 0, width, height);

  return zoneCanvas;
}

function prepareLines(text) {
  return String(text || "")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/\s+/g, " "));
}

function mergeAndDeduplicateLines(collections) {
  const seen = new Set();
  const merged = [];

  for (const lines of collections) {
    for (const line of lines) {
      const key = normalizeForFuzzy(line);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(line);
    }
  }

  return merged;
}

function sanitizeExtractedValue(value) {
  return String(value || "")
    .replace(/^[:\-.,\s]+/, "")
    .replace(/[\s:;\-.,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizePhone(value) {
  const cleaned = sanitizeExtractedValue(value);
  if (!cleaned) return "";

  const match = cleaned.match(/\+?\d[\d\s().-]{5,}\d/);
  if (!match) return cleaned;

  const digits = match[0].replace(/[\s().-]/g, "");
  return digits;
}

function normalizeGuia(value) {
  const cleaned = sanitizeExtractedValue(value).toUpperCase();
  if (!cleaned) return "";

  const labelCut = removeTrailingLabels(cleaned);
  const match = labelCut.match(/[A-Z0-9-]{5,}/g);
  if (!match || !match.length) return labelCut;
  return match.join(" ");
}

function normalizeDateField(value) {
  const cleaned = sanitizeExtractedValue(value).toUpperCase();
  if (!cleaned) return "";

  const direct = cleaned.match(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/);
  if (direct) return direct[0];

  const withMonth = cleaned.match(/\b\d{1,2}\s+DE\s+[A-Z]{3,10}\s+DE\s+\d{2,4}\b/);
  if (withMonth) return withMonth[0];

  return cleaned;
}

function normalizeDescription(value) {
  return sanitizeExtractedValue(
    String(value || "")
      .replace(/\b\d+(?:[.,]\d+)?\s+\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?\b/g, "")
      .replace(/\b\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?\b$/g, "")
      .replace(/^\d+\s+/, "")
  );
}

function normalizeAmount(value) {
  const raw = extractAmount(String(value || ""));
  return raw || "";
}

function extractAmount(line) {
  const matches = String(line || "").match(/\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?/g);
  if (!matches || !matches.length) return "";

  const cleaned = matches
    .map((entry) => entry.replace(/\s+/g, ""))
    .filter((entry) => entry.replace(/[^\d]/g, "").length >= 3);

  if (!cleaned.length) return "";
  return cleaned[cleaned.length - 1];
}

function amountToNumber(amount) {
  const normalized = String(amount || "")
    .replace(/\./g, "")
    .replace(/\s+/g, "")
    .replace(/,/g, ".");

  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? numeric : NaN;
}

function estimateFieldConfidence(zoneConf, labelScore, quality) {
  const confidence = zoneConf * 0.55 + labelScore * 30 + quality * 20;
  return Math.round(clamp(0, 99, confidence));
}

function zoneConfidence(byZone, zoneKey) {
  return Number(byZone?.[zoneKey]?.confidence || 0);
}

function qualityScore(fieldKey, value) {
  if (!value) return 0;

  if (fieldKey === "destinatario") return validateDestinatario(value).ok ? 1 : 0.2;
  if (fieldKey === "telefono") return validateTelefono(value).ok ? 1 : 0.25;
  if (fieldKey === "guia") return validateGuia(value).ok ? 1 : 0.3;
  if (fieldKey === "fechaGuia") return /\d{1,2}/.test(value) ? 0.8 : 0.4;
  if (fieldKey === "total") return amountToNumber(value) > 0 ? 1 : 0.2;
  if (fieldKey === "descripcion") return value.length >= 4 ? 0.85 : 0.2;

  return 0.4;
}

function validateDestinatario(value) {
  const raw = String(value || "").trim();
  if (!raw) return { ok: false };

  const clean = removeDiacritics(raw)
    .toUpperCase()
    .replace(/[^A-Z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const tokens = clean.split(" ").filter(Boolean);
  const letters = clean.replace(/\s/g, "");

  if (tokens.length < 2) return { ok: false };
  if (letters.length < 8) return { ok: false };
  if (tokens.some((token) => token.length < 2)) return { ok: false };

  const digitRatio = raw.replace(/[^0-9]/g, "").length / Math.max(1, raw.length);
  if (digitRatio > 0.12) return { ok: false };

  if (/[\-.,]$/.test(raw)) return { ok: false };
  if (tokens[tokens.length - 1].length <= 2) return { ok: false };

  return { ok: true };
}

function validateTelefono(value) {
  const digits = String(value || "").replace(/[^\d]/g, "");
  return { ok: digits.length >= 7 && digits.length <= 15 };
}

function validateGuia(value) {
  const clean = String(value || "").replace(/[^A-Z0-9]/gi, "");
  return { ok: clean.length >= 5 };
}

async function waitForOpenCv() {
  if (state.cvReady && window.cv && window.cv.Mat) return window.cv;
  if (state.cvPromise) return state.cvPromise;

  state.cvPromise = new Promise((resolve, reject) => {
    const timeoutMs = 45000;
    let settled = false;
    let timer = null;
    let timeoutHandle = null;

    const done = () => {
      if (settled) return;
      settled = true;
      if (timer) clearInterval(timer);
      if (timeoutHandle) clearTimeout(timeoutHandle);
      state.cvReady = true;
      refs.libStatus.textContent = "OpenCV.js listo. OCR por documento habilitado.";
      resolve(window.cv);
    };

    const fail = () => {
      if (settled) return;
      settled = true;
      if (timer) clearInterval(timer);
      if (timeoutHandle) clearTimeout(timeoutHandle);
      reject(new Error("OpenCV.js no se inicializo en tiempo"));
    };

    const check = () => {
      if (window.cv && window.cv.Mat) done();
    };

    check();

    timer = setInterval(check, 150);
    timeoutHandle = setTimeout(() => {
      fail();
    }, timeoutMs);

    if (window.cv) {
      const previous = window.cv.onRuntimeInitialized;
      window.cv.onRuntimeInitialized = () => {
        if (typeof previous === "function") previous();
        check();
      };
    }
  });

  return state.cvPromise;
}

async function getWorker() {
  if (state.worker) return state.worker;

  state.worker = await Tesseract.createWorker({
    logger: (message) => {
      if (!state.processing) return;
      if (message?.status === "recognizing text") {
        const zoneIndex = state.ocrPhase.zoneIndex || 0;
        const zoneCount = Math.max(1, state.ocrPhase.zoneCount || 1);
        const zoneProgress = clamp(0, 1, Number(message.progress) || 0);
        const normalized = (zoneIndex + zoneProgress) / zoneCount;
        state.progress.current = clamp(0, 0.999, normalized);
        updateProgressUI();
      }
    },
  });

  await state.worker.loadLanguage("spa+eng");
  await state.worker.initialize("spa+eng");
  await state.worker.setParameters({
    preserve_interword_spaces: "1",
  });

  refs.libStatus.textContent = "Tesseract y OpenCV listos.";
  return state.worker;
}

async function getRotatedCanvas(file, rotation) {
  const image = await loadImage(file);
  const radians = (rotation * Math.PI) / 180;
  const swap = rotation % 180 !== 0;

  const canvas = document.createElement("canvas");
  canvas.width = swap ? image.height : image.width;
  canvas.height = swap ? image.width : image.height;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(radians);
  ctx.drawImage(image, -image.width / 2, -image.height / 2);
  ctx.restore();

  return canvas;
}

function defaultDocumentCorners(width, height) {
  const marginX = Math.round(width * 0.07);
  const marginY = Math.round(height * 0.06);

  return [
    { x: marginX, y: marginY },
    { x: width - marginX, y: marginY },
    { x: width - marginX, y: height - marginY },
    { x: marginX, y: height - marginY },
  ];
}

function normalizeCorners(corners, width, height) {
  if (!Array.isArray(corners)) return defaultDocumentCorners(width, height);
  const normalized = corners.slice(0, 4).map((point) => ({
    x: clamp(0, width - 1, Number(point?.x || 0)),
    y: clamp(0, height - 1, Number(point?.y || 0)),
  }));

  if (normalized.length < 4) return defaultDocumentCorners(width, height);
  return orderCorners(normalized);
}

function orderCorners(points) {
  const sorted = points.slice().sort((a, b) => a.y - b.y);
  const top = sorted.slice(0, 2).sort((a, b) => a.x - b.x);
  const bottom = sorted.slice(2).sort((a, b) => a.x - b.x);

  const tl = top[0];
  const tr = top[1];
  const bl = bottom[0];
  const br = bottom[1];

  return [tl, tr, br, bl];
}

function approxToPoints(approx) {
  const values = approx.data32S;
  const points = [];

  for (let i = 0; i < values.length; i += 2) {
    points.push({ x: values[i], y: values[i + 1] });
  }

  return points;
}

function polygonArea(points) {
  let total = 0;
  for (let i = 0; i < points.length; i += 1) {
    const current = points[i];
    const next = points[(i + 1) % points.length];
    total += current.x * next.y - next.x * current.y;
  }
  return Math.abs(total / 2);
}

function distance(a, b) {
  return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));
}

function getCanvasPointerPosition(event, canvas) {
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
  const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
  return { x, y };
}

function toSourcePoint(displayPoint, scale) {
  return {
    x: displayPoint.x / scale,
    y: displayPoint.y / scale,
  };
}

function clonePoints(points) {
  if (!Array.isArray(points) || points.length !== 4) return null;
  return points.map((point) => ({ x: Number(point.x), y: Number(point.y) }));
}

function safeDelete(...items) {
  for (const item of items) {
    if (!item) continue;
    try {
      if (typeof item.delete === "function") item.delete();
    } catch (error) {
      // no-op
    }
  }
}

function revokeUrlIfNeeded(url) {
  if (!url) return;
  if (url.startsWith("blob:")) URL.revokeObjectURL(url);
}

function normalizeForFuzzy(text) {
  return removeDiacritics(String(text || ""))
    .toUpperCase()
    .replace(/[01345678]/g, (digit) => ({
      0: "O",
      1: "I",
      3: "E",
      4: "A",
      5: "S",
      6: "G",
      7: "T",
      8: "B",
    }[digit]))
    .replace(/[^A-Z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const matrix = Array.from({ length: b.length + 1 }, () => []);

  for (let i = 0; i <= b.length; i += 1) matrix[i][0] = i;
  for (let j = 0; j <= a.length; j += 1) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i += 1) {
    for (let j = 1; j <= a.length; j += 1) {
      const cost = b[i - 1] === a[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(matrix[i - 1][j] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j - 1] + cost);
    }
  }

  return matrix[b.length][a.length];
}

function average(values) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function clamp(min, max, value) {
  return Math.max(min, Math.min(max, Number(value || 0)));
}

function clamp255(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function removeDiacritics(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/"/g, "&quot;");
}

function createId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function todayStamp() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo cargar la imagen"));
    };

    image.src = url;
  });
}

function downloadTextFile(fileName, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  URL.revokeObjectURL(url);
}

async function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const area = document.createElement("textarea");
  area.value = text;
  document.body.appendChild(area);
  area.select();
  document.execCommand("copy");
  document.body.removeChild(area);
}
