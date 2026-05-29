/**
 * 把一个 DOM 节点截图导出为多页 A4 PDF。
 * 用 html2canvas 把节点光栅化（天然支持中文，绕开 jsPDF 的 CJK 字体嵌入问题），
 * 再用 jsPDF 按 A4 宽度铺图、超长自动分页。
 * 两个库都用动态 import，不进主包。
 */

interface PdfOptions {
  watermark?: string;
}

function addWatermark(pdf: InstanceType<typeof import("jspdf").jsPDF>, text: string) {
  const pageCount = pdf.getNumberOfPages();
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    pdf.setPage(i);
    pdf.saveGraphicsState();
    pdf.setGState(new (pdf as any).GState({ opacity: 0.08 }));
    pdf.setFontSize(28);
    pdf.setTextColor(100, 100, 100);
    const cx = pageW / 2;
    const cy = pageH / 2;
    pdf.text(text, cx, cy, { align: "center", angle: 45 });
    pdf.restoreGraphicsState();
  }
}

export async function exportElementToPdf(el: HTMLElement, filename: string, options?: PdfOptions): Promise<void> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);

  const canvas = await html2canvas(el, {
    scale: 2,
    backgroundColor: "#ffffff",
    useCORS: true,
    logging: false,
  });

  const imgData = canvas.toDataURL("image/png");
  const pdf = new jsPDF("p", "mm", "a4");
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const imgH = (canvas.height * pageW) / canvas.width;

  let heightLeft = imgH;
  let position = 0;
  pdf.addImage(imgData, "PNG", 0, position, pageW, imgH);
  heightLeft -= pageH;
  while (heightLeft > 0) {
    position -= pageH;
    pdf.addPage();
    pdf.addImage(imgData, "PNG", 0, position, pageW, imgH);
    heightLeft -= pageH;
  }

  if (options?.watermark) {
    addWatermark(pdf, options.watermark);
  }

  pdf.save(filename);
}
