import html2canvas from "html2canvas";

export async function captureReportWithHighlight(reportViewEl, grandTotalAmt) {
  if (!reportViewEl) return null;

  const canvas = await html2canvas(reportViewEl, {
    scale: 2,
    useCORS: true,
    allowTaint: true,
    backgroundColor: "#ffffff",
    logging: false,
    windowWidth: reportViewEl.scrollWidth,
    windowHeight: reportViewEl.scrollHeight,
  });

  const containerRect = reportViewEl.getBoundingClientRect();
  let grandTotalEl = null;

  const directGrandRow = reportViewEl.querySelector("tr.summary-row.grand");
  if (directGrandRow) {
    grandTotalEl = directGrandRow;
  }

  const walk = (el) => {
    if (grandTotalEl) return;
    const txt = el.innerText?.trim() || "";
    if (txt.toLowerCase().includes("grand total") && el.children.length === 0) {
      grandTotalEl = el;
      return;
    }
    for (const child of el.children) walk(child);
  };
  if (!grandTotalEl) walk(reportViewEl);

  if (!grandTotalEl && Number.isFinite(grandTotalAmt)) {
    const amountVariants = [
      grandTotalAmt.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      grandTotalAmt.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 }),
      String(grandTotalAmt),
    ];
    const allEls = reportViewEl.querySelectorAll("*");
    for (const el of allEls) {
      const txt = (el.innerText || "").trim();
      if (amountVariants.some((v) => v && txt.includes(v))) {
        const row = el.closest("tr") || el.closest("[class*='row']");
        if (row) {
          grandTotalEl = row;
          break;
        }
      }
    }
  }

  if (!grandTotalEl) {
    const allEls = reportViewEl.querySelectorAll("*");
    for (const el of allEls) {
      if ((el.innerText || "").trim().toLowerCase().includes("grand total")) {
        grandTotalEl = el;
        break;
      }
    }
  }

  const ctx = canvas.getContext("2d");
  const scale = 2;
  let highlightBox = null;

  if (grandTotalEl) {
    const rowEl = grandTotalEl.closest("tr") || grandTotalEl.closest("[class*='row']") || grandTotalEl;
    const rect = rowEl.getBoundingClientRect();

    const x = (rect.left - containerRect.left + reportViewEl.scrollLeft) * scale;
    const y = (rect.top - containerRect.top + reportViewEl.scrollTop) * scale;
    const w = rect.width * scale;
    const h = rect.height * scale;

    const fullX = canvas.width * 0.02;
    const fullW = canvas.width * 0.96;
    const pad = 5 * scale;
    highlightBox = {
      x: Math.min(x - pad, fullX),
      y: y - pad,
      w: Math.max(w + pad * 2, fullW),
      h: h + pad * 2,
    };

    ctx.save();
    ctx.strokeStyle = "#E8212A";
    ctx.lineWidth = 4 * scale;
    ctx.strokeRect(highlightBox.x, highlightBox.y, highlightBox.w, highlightBox.h);
    ctx.fillStyle = "rgba(232, 33, 42, 0.06)";
    ctx.fillRect(highlightBox.x, highlightBox.y, highlightBox.w, highlightBox.h);
    ctx.lineWidth = 1.5 * scale;
    ctx.strokeRect(
      highlightBox.x + 4 * scale,
      highlightBox.y + 4 * scale,
      Math.max(1, highlightBox.w - 8 * scale),
      Math.max(1, highlightBox.h - 8 * scale)
    );
    ctx.restore();
  } else {
    const x = canvas.width * 0.02;
    const y = canvas.height * 0.84;
    const w = canvas.width * 0.96;
    const h = canvas.height * 0.06;
    const pad = 6;
    highlightBox = { x: x - pad, y: y - pad, w: w + pad * 2, h: h + pad * 2 };

    ctx.save();
    ctx.strokeStyle = "#E8212A";
    ctx.lineWidth = 4;
    ctx.strokeRect(highlightBox.x, highlightBox.y, highlightBox.w, highlightBox.h);
    ctx.restore();
  }

  const targetAspect = 1.39;
  const currentAspect = canvas.height / canvas.width;

  if (currentAspect <= targetAspect) {
    return canvas.toDataURL("image/png");
  }

  const cropWidth = canvas.width;
  const cropHeight = Math.floor(cropWidth * targetAspect);
  const safePad = 12 * scale;

  let startY;
  if (highlightBox) {
    const centerY = highlightBox.y + highlightBox.h / 2;
    startY = Math.floor(centerY - cropHeight * 0.72);
  } else {
    startY = canvas.height - cropHeight;
  }

  startY = Math.max(0, Math.min(startY, canvas.height - cropHeight));

  if (highlightBox) {
    if (highlightBox.y < startY + safePad) {
      startY = Math.max(0, Math.floor(highlightBox.y - safePad));
    }
    const boxBottom = highlightBox.y + highlightBox.h;
    const cropBottom = startY + cropHeight;
    if (boxBottom > cropBottom - safePad) {
      startY = Math.min(canvas.height - cropHeight, Math.ceil(boxBottom - cropHeight + safePad));
    }
  }

  const cropped = document.createElement("canvas");
  cropped.width = cropWidth;
  cropped.height = cropHeight;
  const croppedCtx = cropped.getContext("2d");
  croppedCtx.drawImage(canvas, 0, startY, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);

  return cropped.toDataURL("image/png");
}
