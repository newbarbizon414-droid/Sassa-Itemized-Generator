import jsPDF from "jspdf";
import "jspdf-autotable";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import pdfjsWorkerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { captureReportWithHighlight } from "./captureReportWithHighlight";

GlobalWorkerOptions.workerSrc = pdfjsWorkerSrc;

// Render only the first page of a selected PDF so it can be embedded as an image.
async function renderPdfFirstPageToImage(pdfSource) {
  let arrayBuffer;

  if (pdfSource instanceof File) {
    arrayBuffer = await pdfSource.arrayBuffer();
  } else if (typeof pdfSource === "string" && pdfSource.startsWith("data:application/pdf")) {
    const res = await fetch(pdfSource);
    arrayBuffer = await res.arrayBuffer();
  } else {
    throw new Error("Unsupported Z-Reading PDF input.");
  }

  const loadingTask = getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdfDoc = await loadingTask.promise;
  const page = await pdfDoc.getPage(1);
  const viewport = page.getViewport({ scale: 2 });

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Failed to create canvas context for PDF rendering.");

  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toDataURL("image/png");
}

export async function generateSalesPdf({
  flatRows,
  parsed,
  columns,
  attachmentImage = null,
  reportViewEl = null,
  zReadingPdfFile = null,
}) {
  void columns;

  // ── Grand Total amount ───────────────────────────────────────────────────
  const grandTotalGroup = (parsed?.groups || []).find(
    g => g.isSummary && g.label === "Grand Total:"
  );
  const grandTotalAmt = grandTotalGroup?.amt
    ? parseFloat(String(grandTotalGroup.amt).replace(/,/g, ""))
    : flatRows.reduce((s, r) => s + (parseFloat(r.grossSales) || 0), 0);

  const fmtAmt = (n) =>
    n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // ── Original date sold ───────────────────────────────────────────────────
  let originalDate = "";
  if (parsed?.groups) {
    outer: for (const grp of parsed.groups) {
      if (grp.isSummary) continue;
      for (const ln of grp.lines || []) {
        const d = String(ln.date || "").trim();
        if (d) { originalDate = d; break outer; }
      }
    }
  }

  let readableDate = originalDate;
  if (originalDate) {
    const parts = originalDate.split(/[\/\-.]/);
    let d;
    if (parts.length === 3) {
      if (parts[2].length === 4)      d = new Date(parts[2], parts[0] - 1, parts[1]);
      else if (parts[0].length === 4) d = new Date(parts[0], parts[1] - 1, parts[2]);
      else                            d = new Date(parts[2], parts[0] - 1, parts[1]);
    } else {
      d = new Date(originalDate);
    }
    if (!isNaN(d?.getTime())) {
      readableDate = `${d.toLocaleString("en-US", { month: "long" })} ${d.getDate()}, ${d.getFullYear()}`;
    }
  }

  const amtStr = fmtAmt(grandTotalAmt);

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;

  const addImageFit = (dataUrl, topY, maxH) => {
    return new Promise((resolve) => {
      const formatMatch = dataUrl.match(/^data:image\/(\w+);base64,/);
      const fmt = formatMatch ? formatMatch[1].toUpperCase() : "PNG";
      const safeFmt = ["JPEG", "JPG", "PNG", "WEBP"].includes(fmt) ? fmt : "PNG";

      const img = new Image();
      img.src = dataUrl;

      const draw = () => {
        const natW = img.naturalWidth || 800;
        const natH = img.naturalHeight || 600;
        const pxToMm = 0.2646;
        let dW = natW * pxToMm;
        let dH = natH * pxToMm;
        const maxW = pageW - margin * 2;

        if (dW > maxW) {
          dH *= maxW / dW;
          dW = maxW;
        }
        if (dH > maxH) {
          dW *= maxH / dH;
          dH = maxH;
        }

        const imgX = margin + (maxW - dW) / 2;
        doc.addImage(dataUrl, safeFmt, imgX, topY, dW, dH);
        resolve(dH);
      };

      if (img.complete && img.naturalWidth) {
        draw();
      } else {
        img.onload = draw;
        img.onerror = () => resolve(0);
      }
    });
  };

  // ── Page 1: Header ───────────────────────────────────────────────────────
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Sales Summary Report", margin, 18);

  if (parsed?.companyName) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.text(parsed.companyName, margin, 25);
  }
  if (parsed?.dateRange) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(parsed.dateRange, margin, 30);
    doc.setTextColor(0);
  }

  // ── Column layout (mm) ───────────────────────────────────────────────────
  const startX = margin;
  const startY = 38;
  const colW   = [38, 74, 28, 38];
  const rowH   = 8;
  const headH  = 8;
  const rows3  = rowH * 3;

  // ── Draw header row ──────────────────────────────────────────────────────
  const headerLabels = ["Date", "Reference", "Source", "Amount"];
  let cx = startX;
  headerLabels.forEach((label, i) => {
    doc.setFillColor(220, 230, 242);
    doc.rect(cx, startY, colW[i], headH, "F");
    doc.setDrawColor(180);
    doc.rect(cx, startY, colW[i], headH);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(0);
    doc.text(label, cx + 3, startY + 5.5);
    cx += colW[i];
  });

  const dataY = startY + headH;

  // ── Helper: draw a cell ──────────────────────────────────────────────────
  const cell = (x, y, w, h, text, align = "left", bold = false) => {
    doc.setDrawColor(160);
    doc.setFillColor(255, 255, 255);
    doc.rect(x, y, w, h, "FD");
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(10);
    doc.setTextColor(0);
    if (!text) return;
    const textX = align === "right"  ? x + w - 3
                : align === "center" ? x + w / 2
                : x + 3;
    const textY = y + h / 2 + 1.5;
    doc.text(text, textX, textY, { align });
  };

  // Col 0 — Date: merged across all 3 rows
  doc.setDrawColor(160);
  doc.setFillColor(255, 255, 255);
  doc.rect(startX, dataY, colW[0], rows3, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(0);
  doc.text(readableDate, startX + 3, dataY + rows3 / 2 + 1.5);

  // Col 1 — Reference: 3 separate rows
  const references = ["DSR Uploaded", "Itemized Sales Report", "Z-Reading Report"];
  references.forEach((ref, i) => {
    cell(startX + colW[0], dataY + i * rowH, colW[1], rowH, ref, "left");
  });

  // Col 2 — Source: row 0 = "SAP", rows 1-2 = "POS" merged
  cell(startX + colW[0] + colW[1], dataY, colW[2], rowH, "SAP", "center");
  doc.setDrawColor(160);
  doc.setFillColor(255, 255, 255);
  doc.rect(startX + colW[0] + colW[1], dataY + rowH, colW[2], rowH * 2, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(0);
  doc.text(
    "POS",
    startX + colW[0] + colW[1] + colW[2] / 2,
    dataY + rowH + rowH + 1.5,
    { align: "center" }
  );

  // Col 3 — Amount: 3 separate rows, right-aligned
  [amtStr, amtStr, amtStr].forEach((amt, i) => {
    cell(startX + colW[0] + colW[1] + colW[2], dataY + i * rowH, colW[3], rowH, amt, "right");
  });

  const tableBottomY = dataY + rows3;

  // ── Page 1: DSR attachment image (content slot 1) ────────────────────────
  if (attachmentImage) {
    const imgTopY = tableBottomY + 8;
    const maxImgH = pageH - imgTopY - 14;
    await addImageFit(attachmentImage, imgTopY, maxImgH);
  }

  const totalPages = 1 + (reportViewEl ? 1 : 0) + (zReadingPdfFile ? 1 : 0);
  doc.setFontSize(8);
  doc.setTextColor(150);
  doc.text(`Page 1 of ${totalPages}`, pageW / 2, pageH - 8, { align: "center" });

  let currentPage = 1;

  // ── Page 2: Itemized Sales Report ────────────────────────────────────────
  if (reportViewEl) {
    doc.addPage();
    currentPage += 1;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(0);
    doc.text("Itemized Sales Report", margin, 18);

    if (readableDate) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(100);
      doc.text(readableDate, margin, 24);
      doc.setTextColor(0);
    }

    doc.setDrawColor(200);
    doc.line(margin, 27, pageW - margin, 27);

    const captureDataUrl = await captureReportWithHighlight(reportViewEl, grandTotalAmt);
    if (captureDataUrl) {
      const imgTopY = 30;
      const maxImgH = pageH - imgTopY - 14;
      await addImageFit(captureDataUrl, imgTopY, maxImgH);
    }

    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`Page ${currentPage} of ${totalPages}`, pageW / 2, pageH - 8, { align: "center" });
  }

  // ── Page 3: Z-Reading Report (first page of selected PDF) ───────────────
  if (zReadingPdfFile) {
    doc.addPage();
    currentPage += 1;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(0);
    doc.text("Z-Reading Report", margin, 18);

    if (readableDate) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(100);
      doc.text(readableDate, margin, 24);
      doc.setTextColor(0);
    }

    doc.setDrawColor(200);
    doc.line(margin, 27, pageW - margin, 27);

    try {
      const zImageDataUrl = await renderPdfFirstPageToImage(zReadingPdfFile);
      if (zImageDataUrl) {
        const imgTopY = 30;
        const maxImgH = pageH - imgTopY - 14;
        await addImageFit(zImageDataUrl, imgTopY, maxImgH);
      }
    } catch (err) {
      console.error("Failed to render Z-Reading PDF:", err);
    }

    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`Page ${currentPage} of ${totalPages}`, pageW / 2, pageH - 8, { align: "center" });
  }

  // ── Save ─────────────────────────────────────────────────────────────────
  const companyShort = "SAFM";
  const fileName = readableDate
    ? `${companyShort} Sales - ${readableDate}.pdf`
    : `${companyShort} Sales.pdf`;

  doc.save(fileName);
}