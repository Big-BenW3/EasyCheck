export type PdfPageImage = {
  file: File;
  name: string;
};

export async function pdfToPageFiles(file: File): Promise<PdfPageImage[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdfDocument = await pdfjs.getDocument({ data: bytes }).promise;
  const pages: PdfPageImage[] = [];

  for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber++) {
    const page = await pdfDocument.getPage(pageNumber);
    const scale = 1.8;
    const viewport = page.getViewport({ scale });
    const canvas = window.document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas unavailable for PDF rendering");

    await page.render({ canvasContext: context, viewport }).promise;
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value:Blob|null) => value ? resolve(value) : reject(new Error("PDF page conversion failed")), "image/png", 1);
    });

    const name = `${file.name.replace(/\.pdf$/i, "")}-page-${pageNumber}.png`;
    pages.push({ file: new File([blob], name, { type: "image/png" }), name });
  }

  return pages;
}