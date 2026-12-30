import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { PrintFormat, School } from '../types/database';

export function getPaperDimensionsMm(format: PrintFormat): [number, number] {
  // F4 Indonesia / Folio = 215 x 330 mm; A4 = 210 x 297 mm
  return format === 'F4' ? [215, 330] : [210, 297];
}

export function formatIndonesianDate(dateInput?: string | Date | null): string {
  const dateObj =
    dateInput instanceof Date
      ? dateInput
      : dateInput
        ? new Date(dateInput)
        : new Date();
  if (Number.isNaN(dateObj.getTime())) {
    return typeof dateInput === 'string' ? dateInput : '—';
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(dateObj);
}

/**
 * Mengonversi URL gambar (logo sekolah / signed URL foto siswa) menjadi DataURL untuk jsPDF.
 * Mengembalikan null secara aman jika gambar gagal diambil atau diblokir CORS.
 */
export async function loadImageAsDataUrl(
  url: string | null | undefined,
): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  if (!url) return null;
  try {
    const response = await fetch(url, { mode: 'cors' });
    if (!response.ok) return null;
    const blob = await response.blob();
    const mime = blob.type.toLowerCase();
    const format: 'PNG' | 'JPEG' = mime.includes('png') ? 'PNG' : 'JPEG';

    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });

    if (!dataUrl) return null;
    return { dataUrl, format };
  } catch {
    return null;
  }
}

export function exportRowsToXlsx(
  fileName: string,
  sheetName: string,
  rows: Record<string, string | number | boolean | null | undefined>[],
): void {
  const safeRows = rows.length > 0 ? rows : [{ Keterangan: 'Tidak ada data' }];
  const worksheet = XLSX.utils.json_to_sheet(safeRows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  const finalName = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  XLSX.writeFile(workbook, finalName);
}

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportRowsToCsv(
  fileName: string,
  rows: Record<string, string | number | boolean | null | undefined>[],
): void {
  const safeRows = rows.length > 0 ? rows : [{ Keterangan: 'Tidak ada data' }];
  const headers = Object.keys(safeRows[0]);
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...safeRows.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(',')),
  ];
  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function exportReportTableToPdf(options: {
  fileName: string;
  title: string;
  subtitle?: string;
  school: School | null;
  paperFormat?: PrintFormat;
  orientation?: 'portrait' | 'landscape';
  headers: string[];
  rows: (string | number)[][];
}): Promise<void> {
  const format = options.paperFormat ?? options.school?.default_print_format ?? 'F4';
  const [w, h] = getPaperDimensionsMm(format);
  const orientation = options.orientation ?? 'landscape';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [w, h],
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;

  // Optional school logo
  const logoImg = await loadImageAsDataUrl(options.school?.logo_url);
  if (logoImg) {
    try {
      doc.addImage(logoImg.dataUrl, logoImg.format, marginX, 10, 16, 16);
    } catch {
      // Ignore logo decode failure
    }
  }

  // Formal School Kop Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text((options.school?.name || 'SATUAN PENDIDIKAN').toUpperCase(), pageWidth / 2, 15, {
    align: 'center',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const metaLine = [
    options.school?.npsn ? `NPSN: ${options.school.npsn}` : null,
    options.school?.address || null,
    options.school?.phone ? `Telp. ${options.school.phone}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  doc.text(metaLine || 'Sistem Buku Induk Siswa Digital (BISD)', pageWidth / 2, 20, {
    align: 'center',
  });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(marginX, 27, pageWidth - marginX, 27);
  doc.setLineWidth(0.2);
  doc.line(marginX, 28.2, pageWidth - marginX, 28.2);

  // Report title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(options.title.toUpperCase(), pageWidth / 2, 34, { align: 'center' });

  if (options.subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(options.subtitle, pageWidth / 2, 39, { align: 'center' });
    doc.setTextColor(15, 23, 42);
  }

  autoTable(doc, {
    startY: options.subtitle ? 43 : 39,
    head: [options.headers],
    body: options.rows.length > 0 ? options.rows : [['—', 'Tidak ada data tersedia']],
    margin: { left: marginX, right: marginX, bottom: 20 },
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.15,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  // Signature block at bottom of last page
  const lastTableY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 60;
  let sigY = lastTableY + 10;
  if (sigY + 34 > pageHeight - 16) {
    doc.addPage();
    sigY = 22;
  }

  const sigX = pageWidth - marginX - 65;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `${options.school?.regency || 'Tempat'}, ${formatIndonesianDate(new Date())}`,
    sigX,
    sigY,
  );
  doc.text('Mengetahui,', sigX, sigY + 4.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Kepala Sekolah', sigX, sigY + 9);
  doc.text(
    options.school?.headmaster_name || '__________________________',
    sigX,
    sigY + 25,
  );
  doc.setFont('helvetica', 'normal');
  doc.text(`NIP. ${options.school?.headmaster_nip || '—'}`, sigX, sigY + 29.5);

  // Page numbers & print timestamp on every page
  const totalPages = doc.getNumberOfPages();
  const printStamp = `Dicetak: ${formatIndonesianDate(new Date())} · Format ${format}`;
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(printStamp, marginX, pageHeight - 8);
    doc.text(`Halaman ${i} dari ${totalPages}`, pageWidth - marginX, pageHeight - 8, {
      align: 'right',
    });
  }

  const finalName = options.fileName.endsWith('.pdf')
    ? options.fileName
    : `${options.fileName}.pdf`;
  doc.save(finalName);
}
