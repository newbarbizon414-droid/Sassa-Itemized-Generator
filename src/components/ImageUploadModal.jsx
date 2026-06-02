import { useEffect, useRef, useState } from "react";

export default function ImageUploadModal({ onConfirm, onClose }) {
  const [preview, setPreview] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [copySuccess, setCopySuccess] = useState(false);

  const fileInputRef = useRef(null);

  // ── PDF upload state ─────────────────────────────────────────────────────
  const [pdfFile, setPdfFile] = useState(null);
  const [pdfName, setPdfName] = useState("");
  const [pdfDragging, setPdfDragging] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const pdfInputRef = useRef(null);
  
  // The required network path
  const REQUIRED_PDF_PATH = "\\\\192.168.0.1\\nbfifilestorage\\Sassa Festival Mall\\SAFM Z-Reading Report";

  useEffect(() => {
    const handlePaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) readImageFile(file);
          break;
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  const readImageFile = (file) => {
    setError("");
    if (!file.type.startsWith("image/")) {
      setError("Only image files are supported.");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => setPreview(e.target.result);
    reader.readAsDataURL(file);
  };

  const readPdfFile = (file) => {
    setPdfError("");
    const isPdf = file.type === "application/pdf" || String(file.name || "").toLowerCase().endsWith(".pdf");
    if (!isPdf) {
      setPdfError("Only PDF files are supported.");
      return;
    }
    setPdfName(file.name);
    setPdfFile(file);
  };

  // ── Image drag/drop ──────────────────────────────────────────────────────
  const onDragOver = (e) => { e.preventDefault(); setDragging(true); };
  const onDragLeave = () => setDragging(false);
  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readImageFile(file);
  };
  const onFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) readImageFile(file);
    e.target.value = "";
  };

  // ── PDF drag/drop ────────────────────────────────────────────────────────
  const onPdfDragOver = (e) => { e.preventDefault(); setPdfDragging(true); };
  const onPdfDragLeave = () => setPdfDragging(false);
  const onPdfDrop = (e) => {
    e.preventDefault();
    setPdfDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readPdfFile(file);
  };
  const onPdfFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) readPdfFile(file);
    e.target.value = "";
  };

  const onBackdropClick = (e) => {
    if (e.target === e.currentTarget) onClose();
  };

  const handleCopyPath = () => {
    navigator.clipboard.writeText(REQUIRED_PDF_PATH).then(() => {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    });
  };

  const isReady = preview && pdfFile;

  return (
    <div
      onClick={onBackdropClick}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          borderRadius: 16,
          border: "1px solid #e0e0e0",
          padding: "24px",
          width: "100%",
          maxWidth: 480,
          maxHeight: "90vh",
          overflowY: "auto",
          boxSizing: "border-box",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>Attach Files</h2>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18 }}
          >
            ✕
          </button>
        </div>

        {/* ── Section 1: Screenshot (SAP DSR) ─────────────────────────────── */}
        <p style={{ margin: "0 0 6px", fontSize: 13, fontWeight: 600, color: "#333" }}>
          1. SAP Screenshot <span style={{ color: "#E24B4A" }}>*</span>
        </p>
        <p style={{ margin: "0 0 10px", fontSize: 12, color: "#666", lineHeight: 1.5 }}>
          Added on page 1 below the summary table. Paste, drop, or browse.
        </p>

        <div
          onClick={() => !preview && fileInputRef.current?.click()}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          style={{
            border: `1.5px dashed ${dragging ? "#378ADD" : "#bbb"}`,
            borderRadius: 10,
            background: dragging ? "#E6F1FB" : "#fafafa",
            minHeight: preview ? "auto" : 120,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            cursor: preview ? "default" : "pointer",
            overflow: "hidden",
            padding: 12,
          }}
        >
          {preview ? (
            <>
              <img
                src={preview}
                alt="Attachment preview"
                style={{ display: "block", maxWidth: "100%", maxHeight: 220, objectFit: "contain", borderRadius: 8 }}
              />
              <button
                onClick={(e) => { e.stopPropagation(); setPreview(null); setError(""); }}
                style={{
                  marginTop: 10,
                  border: "1px solid #bbb",
                  borderRadius: 6,
                  fontSize: 12,
                  background: "transparent",
                  padding: "4px 10px",
                  cursor: "pointer",
                }}
              >
                Remove image
              </button>
            </>
          ) : (
            <>
              <p style={{ margin: 0, fontSize: 13, color: "#666", textAlign: "center" }}>Drop image here or browse</p>
              <p style={{ margin: "4px 0 0", fontSize: 11, color: "#999" }}>PNG, JPG, WEBP accepted</p>
            </>
          )}
        </div>
        <input ref={fileInputRef} type="file" accept="image/*" onChange={onFileChange} style={{ display: "none" }} />
        {error && <p style={{ margin: "6px 0 0", fontSize: 12, color: "#E24B4A" }}>{error}</p>}

        {/* ── Divider ──────────────────────────────────────────────────────── */}
        <hr style={{ border: "none", borderTop: "1px solid #eee", margin: "18px 0" }} />

        {/* ── Section 2: PDF Upload (Z-Reading / other) ────────────────────── */}
        <p style={{ margin: "0 0 6px", fontSize: 13, fontWeight: 600, color: "#333" }}>
          2. PDF Attachment <span style={{ color: "#E24B4A" }}>*</span>
        </p>
        <p style={{ margin: "0 0 10px", fontSize: 12, color: "#666", lineHeight: 1.5 }}>
          This PDF will be appended as an additional page (e.g. Z-Reading Report).
        </p>

        {/* ── Network Path Helper ──────────────────────────────────────── */}
        <div style={{
          background: "#FFF8E1",
          border: "1px solid #FFE082",
          borderRadius: 8,
          padding: "10px 12px",
          marginBottom: 12,
        }}>
          <p style={{ margin: "0 0 6px", fontSize: 12, fontWeight: 600, color: "#F57F17" }}>
            📂 Where to find the Z-Reading:
          </p>
          <div style={{ display: "flex", alignItems: "center", gap: 8, background: "#fff", borderRadius: 6, padding: "6px 8px", border: "1px solid #eee" }}>
            <code style={{ flex: 1, margin: 0, fontSize: 11, color: "#333", wordBreak: "break-all" }}>
              {REQUIRED_PDF_PATH}
            </code>
            <button 
              onClick={handleCopyPath} 
              title="Copy folder path"
              style={{
                background: copySuccess ? "#4CAF50" : "#f0f0f0",
                color: copySuccess ? "#fff" : "#333",
                border: "1px solid #ddd",
                borderRadius: 4,
                padding: "3px 8px",
                fontSize: 11,
                cursor: "pointer",
                whiteSpace: "nowrap",
                transition: "all 0.2s"
              }}
            >
              {copySuccess ? "✓ Copied" : "Copy"}
            </button>
          </div>
          <p style={{ margin: "6px 0 0", fontSize: 10, color: "#888" }}>
            Tip: Click "Copy", then paste (Ctrl+V) into the File Explorer address bar to jump directly to the folder.
          </p>
        </div>

        <div
          onClick={() => !pdfFile && pdfInputRef.current?.click()}
          onDragOver={onPdfDragOver}
          onDragLeave={onPdfDragLeave}
          onDrop={onPdfDrop}
          style={{
            border: `1.5px dashed ${pdfDragging ? "#378ADD" : "#bbb"}`,
            borderRadius: 10,
            background: pdfDragging ? "#E6F1FB" : "#fafafa",
            minHeight: 90,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            cursor: pdfFile ? "default" : "pointer",
            padding: 12,
          }}
        >
          {pdfFile ? (
            <div style={{ textAlign: "center" }}>
              <div style={{ fontSize: 28, marginBottom: 6 }}>📄</div>
              <p style={{ margin: 0, fontSize: 13, color: "#333", fontWeight: 500 }}>{pdfName}</p>
              <button
                onClick={(e) => { e.stopPropagation(); setPdfFile(null); setPdfName(""); setPdfError(""); }}
                style={{
                  marginTop: 8,
                  border: "1px solid #bbb",
                  borderRadius: 6,
                  fontSize: 12,
                  background: "transparent",
                  padding: "4px 10px",
                  cursor: "pointer",
                }}
              >
                Remove PDF
              </button>
            </div>
          ) : (
            <>
              <p style={{ margin: 0, fontSize: 13, color: "#666", textAlign: "center" }}>Drop PDF here or browse</p>
              <p style={{ margin: "4px 0 0", fontSize: 11, color: "#999" }}>PDF files only</p>
            </>
          )}
        </div>
        <input ref={pdfInputRef} type="file" accept="application/pdf" onChange={onPdfFileChange} style={{ display: "none" }} />
        {pdfError && <p style={{ margin: "6px 0 0", fontSize: 12, color: "#E24B4A" }}>{pdfError}</p>}

        {/* ── Actions ──────────────────────────────────────────────────────── */}
        <div style={{ display: "flex", gap: 10, marginTop: 20, justifyContent: "flex-end", alignItems: "center" }}>
          {!isReady && (
            <span style={{ fontSize: 12, color: "#E24B4A", marginRight: "auto" }}>
              Both files are required to generate.
            </span>
          )}
          <button
            onClick={() => onConfirm(preview, pdfFile)}
            disabled={!isReady}
            style={{
              padding: "8px 16px",
              borderRadius: 8,
              border: "none",
              background: isReady ? "#378ADD" : "#ccc",
              color: "#fff",
              cursor: isReady ? "pointer" : "not-allowed",
              fontSize: 13,
              fontWeight: 500,
              transition: "background 0.2s",
            }}
          >
            Generate PDF
          </button>
        </div>
      </div>
    </div>
  );
}