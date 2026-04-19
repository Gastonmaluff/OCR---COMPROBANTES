const state = {
  files: [],
  records: [],
  worker: null,
  processing: false,
  progress: {
    done: 0,
    total: 0,
    current: 0,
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
  filterStatus: document.getElementById("filterStatus"),
  contrastInput: document.getElementById("contrastInput"),
  contrastValue: document.getElementById("contrastValue"),
  counterSummary: document.getElementById("counterSummary"),
  progressText: document.getElementById("progressText"),
  progressPercent: document.getElementById("progressPercent"),
  progressBar: document.getElementById("progressBar"),
  resultsBody: document.getElementById("resultsBody"),
  ocrModal: document.getElementById("ocrModal"),
  closeModalBtn: document.getElementById("closeModalBtn"),
  ocrTextContent: document.getElementById("ocrTextContent"),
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
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeOcrModal();
  });

  renderPreview();
  renderResultsTable();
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
      rotation: 0,
    });
  }

  renderPreview();
  updateActionStates();
}

function removeFile(fileId) {
  if (state.processing) return;
  const index = state.files.findIndex((item) => item.id === fileId);
  if (index < 0) return;
  URL.revokeObjectURL(state.files[index].previewUrl);
  state.files.splice(index, 1);
  renderPreview();
  updateActionStates();
}

function updateRotation(fileId, rotation) {
  const item = state.files.find((entry) => entry.id === fileId);
  if (!item) return;
  item.rotation = Number(rotation) || 0;
}

function clearAll() {
  if (state.processing) return;
  for (const item of state.files) URL.revokeObjectURL(item.previewUrl);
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
    refs.previewGrid.innerHTML = `<div class="text-center">No hay imágenes cargadas todavía.</div>`;
    return;
  }

  refs.previewGrid.innerHTML = state.files
    .map(
      (item) => `
      <article class="preview-card">
        <img src="${item.previewUrl}" alt="${escapeHtml(item.file.name)}" />
        <div class="preview-meta">
          <strong title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</strong>
          <div class="inline">
            <label for="rot-${item.id}">Rotación:</label>
            <select id="rot-${item.id}" data-preview-action="rotation" data-id="${item.id}" ${
              state.processing ? "disabled" : ""
            }>
              ${[0, 90, 180, 270]
                .map(
                  (deg) =>
                    `<option value="${deg}" ${item.rotation === deg ? "selected" : ""}>${deg}°</option>`
                )
                .join("")}
            </select>
          </div>
          <button class="btn btn-muted" type="button" data-preview-action="remove" data-id="${item.id}" ${
            state.processing ? "disabled" : ""
          }>
            Eliminar
          </button>
        </div>
      </article>
    `
    )
    .join("");

  refs.previewGrid.querySelectorAll("[data-preview-action='remove']").forEach((button) => {
    button.addEventListener("click", () => removeFile(button.dataset.id));
  });
  refs.previewGrid.querySelectorAll("[data-preview-action='rotation']").forEach((select) => {
    select.addEventListener("change", () => updateRotation(select.dataset.id, select.value));
  });
}

async function processBatch() {
  if (!state.files.length || state.processing) return;
  if (!window.Tesseract || !window.XLSX) {
    alert("No se cargaron las librerías necesarias (Tesseract.js / SheetJS).");
    return;
  }

  state.processing = true;
  state.records = [];
  state.progress = {
    done: 0,
    total: state.files.length,
    current: 0,
  };
  updateActionStates();
  renderResultsTable();
  updateCounters();
  updateProgressUI();

  try {
    const worker = await getWorker();
    const contrast = Number(refs.contrastInput.value) / 100;

    for (let i = 0; i < state.files.length; i += 1) {
      const item = state.files[i];
      state.progress.current = 0;
      refs.progressText.textContent = `Procesando ${i + 1}/${state.files.length}: ${item.file.name}`;
      updateProgressUI();

      try {
        const preprocessedCanvas = await preprocessImage(item.file, item.rotation, contrast);
        const result = await worker.recognize(preprocessedCanvas);
        const record = buildRecord(item.file.name, result?.data?.text || "", result?.data?.confidence || 0);
        state.records.push(record);
      } catch (error) {
        state.records.push({
          id: createId(),
          fileName: item.file.name,
          destinatario: "",
          telefono: "",
          guia: "",
          fechaGuia: "",
          descripcion: "",
          total: "",
          confidenceValue: 0,
          confidence: "0.0%",
          status: "Revisar",
          manualStatus: false,
          ocrText: `Error al procesar imagen: ${error instanceof Error ? error.message : String(error)}`,
        });
      }

      state.progress.done += 1;
      state.progress.current = 0;
      updateProgressUI();
      renderResultsTable();
      updateCounters();
    }

    refs.progressText.textContent = `Completado: ${state.progress.done}/${state.progress.total} procesados`;
  } catch (error) {
    refs.progressText.textContent = `Error en OCR: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    state.processing = false;
    updateProgressUI();
    updateActionStates();
    renderPreview();
    renderResultsTable();
    updateCounters();
  }
}

async function getWorker() {
  if (state.worker) return state.worker;

  state.worker = await Tesseract.createWorker({
    logger: (message) => {
      if (!state.processing) return;
      if (message?.status === "recognizing text") {
        state.progress.current = clamp01(Number(message.progress) || 0);
        updateProgressUI();
      }
    },
  });

  await state.worker.loadLanguage("spa+eng");
  await state.worker.initialize("spa+eng");
  await state.worker.setParameters({
    preserve_interword_spaces: "1",
  });

  return state.worker;
}

async function preprocessImage(file, rotation, contrast) {
  const image = await loadImage(file);
  const radians = (rotation * Math.PI) / 180;
  const swapSides = rotation % 180 !== 0;

  const canvas = document.createElement("canvas");
  canvas.width = swapSides ? image.height : image.width;
  canvas.height = swapSides ? image.width : image.height;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No se pudo obtener contexto de canvas.");

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(radians);
  ctx.drawImage(image, -image.width / 2, -image.height / 2);
  ctx.restore();

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  for (let i = 0; i < pixels.length; i += 4) {
    const gray = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    const adjusted = clamp255((gray - 128) * contrast + 128);
    pixels[i] = adjusted;
    pixels[i + 1] = adjusted;
    pixels[i + 2] = adjusted;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

function buildRecord(fileName, ocrText, confidenceValue) {
  const parsed = parseReceiptText(ocrText);
  const numericConfidence = Number(confidenceValue) || 0;

  const record = {
    id: createId(),
    fileName,
    destinatario: parsed.destinatario,
    telefono: parsed.telefono,
    guia: parsed.guia,
    fechaGuia: parsed.fechaGuia,
    descripcion: parsed.descripcion,
    total: parsed.total,
    confidenceValue: numericConfidence,
    confidence: `${numericConfidence.toFixed(1)}%`,
    status: "Revisar",
    manualStatus: false,
    ocrText,
  };

  record.status = inferStatus(record);
  return record;
}

function parseReceiptText(rawText) {
  const normalizedText = normalizeOcrText(rawText);
  const lines = normalizedText.split("\n").map((line) => line.trim()).filter(Boolean);

  const destinatario = extractByLabel(lines, {
    labelRegex: /^DESTINATARIO\b/,
  });
  const telefono = cleanPhone(
    extractByLabel(lines, {
      labelRegex: /^TELEFONO\b/,
      excludeRegex: /^TELEFONO\s+REMITENTE\b/,
    })
  );
  const guia = extractByLabel(lines, {
    labelRegex: /^GUIA\b/,
    excludeRegex: /^FECHA\s+GUIA\b/,
  });
  const fechaGuia = extractByLabel(lines, {
    labelRegex: /^FECHA\s+GUIA\b/,
  });
  const descripcion = extractDescription(lines);
  const total = extractTotal(lines);

  return {
    destinatario,
    telefono,
    guia,
    fechaGuia,
    descripcion,
    total,
  };
}

function normalizeOcrText(text) {
  return String(text || "")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) =>
      removeDiacritics(line)
        .toUpperCase()
        .replace(/[|]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter(Boolean)
    .join("\n");
}

function extractByLabel(lines, options) {
  const { labelRegex, excludeRegex } = options;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (excludeRegex && excludeRegex.test(line)) continue;
    if (!labelRegex.test(line)) continue;

    let value = line.replace(labelRegex, "").replace(/^[:\-\s]+/, "").trim();
    value = cutAtNextLabel(value);
    if (!value || isLikelyLabel(value)) value = findNextValueLine(lines, i + 1, 3);
    value = sanitizeValue(value);
    if (value) return value;
  }
  return "";
}

function findNextValueLine(lines, start, maxLookAhead) {
  for (let j = start; j < Math.min(lines.length, start + maxLookAhead); j += 1) {
    const candidate = sanitizeValue(cutAtNextLabel(lines[j]));
    if (!candidate || isLikelyLabel(candidate)) continue;
    return candidate;
  }
  return "";
}

function extractDescription(lines) {
  const headerIndex = lines.findIndex((line) => /\bDESCRIPCION\b/.test(line));
  if (headerIndex >= 0) {
    for (let i = headerIndex + 1; i < Math.min(lines.length, headerIndex + 8); i += 1) {
      const line = lines[i];
      if (/^TOTAL\b/.test(line)) break;
      if (isLikelyLabel(line)) continue;
      const cleaned = cleanDescription(line);
      if (cleaned) return cleaned;
    }
  }

  const totalIndex = lines.findIndex((line) => /^TOTAL\b/.test(line));
  if (totalIndex > 0) {
    for (let i = totalIndex - 1; i >= Math.max(0, totalIndex - 6); i -= 1) {
      const line = lines[i];
      if (isLikelyLabel(line)) continue;
      const cleaned = cleanDescription(line);
      if (cleaned) return cleaned;
    }
  }
  return "";
}

function cleanDescription(value) {
  const cleaned = sanitizeValue(
    String(value || "")
      .replace(/\b\d+(?:[.,]\d+)?\s+\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?\b/g, "")
      .replace(/\b\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?\b$/g, "")
      .replace(/^\d+\s+/g, "")
      .trim()
  );
  return cleaned.length > 2 ? cleaned : "";
}

function extractTotal(lines) {
  const totalIndex = lines.findIndex((line) => /^TOTAL\b/.test(line));
  if (totalIndex < 0) return "";

  const currentLine = lines[totalIndex];
  const fromCurrent = getLastAmount(currentLine);
  if (fromCurrent) return fromCurrent;

  const nextLine = lines[totalIndex + 1] || "";
  const fromNext = getLastAmount(nextLine);
  if (fromNext) return fromNext;

  const fallback = sanitizeValue(currentLine.replace(/^TOTAL\b/, "").trim());
  return cutAtNextLabel(fallback);
}

function getLastAmount(line) {
  const matches = String(line || "").match(/\d{1,3}(?:[.\s]\d{3})*(?:,\d{2})?/g);
  if (!matches || !matches.length) return "";
  const cleaned = matches
    .map((value) => value.replace(/\s+/g, ""))
    .filter((value) => value.replace(/[^\d]/g, "").length >= 3);
  return cleaned.length ? cleaned[cleaned.length - 1] : "";
}

function cutAtNextLabel(value) {
  const labelsRegex =
    /\b(TELEFONO\s+REMITENTE|TELEFONO|DESTINATARIO|GUIA|FECHA\s+GUIA|CONDICION|CLIENTE|REMITENTE|DIRECCION|DESCRIPCION|TOTAL|FIRMA|ACLARACION)\b/;
  const index = String(value || "").search(labelsRegex);
  if (index > 0) return value.slice(0, index).trim();
  return String(value || "").trim();
}

function sanitizeValue(value) {
  return String(value || "")
    .replace(/^[:\-.,\s]+/, "")
    .replace(/[\s:;\-.,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanPhone(value) {
  const raw = sanitizeValue(value);
  if (!raw) return "";
  const matched = raw.match(/\+?\d[\d\s().-]{5,}\d/);
  return matched ? matched[0].replace(/[^\d+]/g, "") : raw;
}

function isLikelyLabel(line) {
  return /^(MULTIENVIOS|PEDIDOS|SUCURSAL|ZONA|FECHA GUIA|GUIA|CONDICION|CLIENTE|REMITENTE|TELEFONO|DESTINATARIO|DIRECCION|DESCRIPCION|CANTIDAD|MONTO|TOTAL|ACUSE|FIRMA|ACLARACION|FECHAHORA)\b/.test(
    String(line || "")
  );
}

function inferStatus(record) {
  if (!sanitizeValue(record.destinatario)) return "Revisar";
  if (!sanitizeValue(record.guia) && !sanitizeValue(record.telefono) && !sanitizeValue(record.total)) {
    return "Revisar";
  }
  if ((Number(record.confidenceValue) || 0) < 45) return "Revisar";
  return "OK";
}

function renderResultsTable() {
  const rows = getFilteredRecords();
  if (!rows.length) {
    refs.resultsBody.innerHTML = `<tr><td class="text-center" colspan="10">Sin resultados para mostrar.</td></tr>`;
    return;
  }

  refs.resultsBody.innerHTML = rows
    .map(
      (record) => `
      <tr>
        <td title="${escapeHtml(record.fileName)}">${escapeHtml(record.fileName)}</td>
        <td>${editableInput(record.id, "destinatario", record.destinatario)}</td>
        <td>${editableInput(record.id, "telefono", record.telefono)}</td>
        <td>${editableInput(record.id, "guia", record.guia)}</td>
        <td>${editableInput(record.id, "fechaGuia", record.fechaGuia)}</td>
        <td>${editableInput(record.id, "descripcion", record.descripcion)}</td>
        <td>${editableInput(record.id, "total", record.total)}</td>
        <td>${escapeHtml(record.confidence)}</td>
        <td>${statusSelect(record)}</td>
        <td>
          <button class="btn btn-muted" data-action="open-ocr" data-id="${record.id}" type="button">Ver OCR</button>
        </td>
      </tr>
    `
    )
    .join("");
}

function editableInput(id, field, value) {
  return `<input type="text" data-field="${field}" data-id="${id}" value="${escapeAttr(value)}" ${
    state.processing ? "disabled" : ""
  } />`;
}

function statusSelect(record) {
  return `
    <select data-field="status" data-id="${record.id}" ${state.processing ? "disabled" : ""}>
      <option value="OK" ${record.status === "OK" ? "selected" : ""}>OK</option>
      <option value="Revisar" ${record.status === "Revisar" ? "selected" : ""}>Revisar</option>
    </select>
  `;
}

function handleTableEdit(event) {
  const target = event.target;
  const id = target?.dataset?.id;
  const field = target?.dataset?.field;
  if (!id || !field) return;

  const record = state.records.find((entry) => entry.id === id);
  if (!record) return;

  const value = String(target.value || "").trim();
  if (field === "status") {
    record.status = value === "OK" ? "OK" : "Revisar";
    record.manualStatus = true;
  } else {
    record[field] = value;
    if (!record.manualStatus) record.status = inferStatus(record);
  }

  updateCounters();
  if (refs.filterStatus.value !== "all" || field === "status") renderResultsTable();
}

function handleTableActions(event) {
  const button = event.target.closest("button[data-action='open-ocr']");
  if (!button) return;
  const id = button.dataset.id;
  const record = state.records.find((entry) => entry.id === id);
  if (!record) return;
  openOcrModal(record.ocrText);
}

function updateProgressUI() {
  const { done, total, current } = state.progress;
  const percent = total ? ((done + current) / total) * 100 : 0;
  const safe = Math.min(100, Math.max(0, percent));
  refs.progressBar.style.width = `${safe.toFixed(2)}%`;
  refs.progressPercent.textContent = `${Math.round(safe)}%`;
  if (!state.processing && done === 0) refs.progressText.textContent = "Sin procesamiento activo";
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
    Telefono: record.telefono,
    Guia: record.guia,
    "Fecha guia": record.fechaGuia,
    Descripcion: record.descripcion,
    Total: record.total,
    Confianza: record.confidence,
    Estado: record.status,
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
    const line = headers
      .map((header) => `"${String(row[header] || "").replace(/"/g, '""')}"`)
      .join(",");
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

function openOcrModal(text) {
  refs.ocrTextContent.textContent = text || "(Sin texto OCR)";
  refs.ocrModal.classList.remove("hidden");
}

function closeOcrModal() {
  refs.ocrModal.classList.add("hidden");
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

  const fallbackInput = document.createElement("textarea");
  fallbackInput.value = text;
  document.body.appendChild(fallbackInput);
  fallbackInput.select();
  document.execCommand("copy");
  document.body.removeChild(fallbackInput);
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
      reject(new Error("No se pudo cargar la imagen."));
    };
    image.src = url;
  });
}

function createId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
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

function clamp255(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function todayStamp() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}
