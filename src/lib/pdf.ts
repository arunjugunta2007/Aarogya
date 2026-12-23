import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';

export interface PrintablePrescription {
  prescriptionCode: string;
  patientName: string;
  patientCode: string;
  doctorName: string;
  doctorSpecialization: string;
  issuedAt?: string;
  createdAt: string;
  medications: Array<{
    name: string;
    dosage: string;
    frequency: string;
    duration: string;
    timing?: string;
    instructions?: string;
  }>;
  suggestions?: string;
  lifestyle?: string;
  recommendedTests?: string;
  followUpDate?: string;
}

export interface PrintableOpSlip {
  opNumber?: string;
  bookingId?: string;
  tokenNumber?: string;
  qrReference?: string;
  patientName: string;
  patientCode: string;
  patientAge?: number;
  patientGender?: string;
  hospitalName: string;
  hospitalAddress?: string;
  department?: string;
  doctorName: string;
  doctorSpecialization?: string;
  slotDate: string;
  slotTime: string;
  reportingTime?: string;
  bookingStatus?: string;
  consultationFee?: number;
  paymentStatus?: string;
  language?: string;
}

export function downloadPrescriptionPdf(rx: PrintablePrescription): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 56;

  // Header brand bar
  doc.setFillColor(36, 87, 214);
  doc.rect(0, 0, pageWidth, 8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(16, 17, 20);
  doc.text('Aarogya', 48, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(114, 119, 128);
  doc.text('Intelligent Rural Telemedicine Platform', 48, y + 16);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(36, 87, 214);
  doc.text(`Prescription ${rx.prescriptionCode}`, pageWidth - 48, y, { align: 'right' });

  const dateStr = new Date(rx.issuedAt || rx.createdAt).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(114, 119, 128);
  doc.text(`Date: ${dateStr}`, pageWidth - 48, y + 16, { align: 'right' });

  y += 42;
  doc.setDrawColor(229, 231, 235);
  doc.line(48, y, pageWidth - 48, y);
  y += 24;

  // Patient & Doctor details
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(114, 119, 128);
  doc.text('PATIENT', 48, y);
  doc.text('PRESCRIBING DOCTOR', pageWidth / 2 + 12, y);

  y += 16;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(16, 17, 20);
  doc.text(rx.patientName, 48, y);
  doc.text(rx.doctorName, pageWidth / 2 + 12, y);

  y += 15;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(114, 119, 128);
  doc.text(`Patient ID: ${rx.patientCode}`, 48, y);
  doc.text(rx.doctorSpecialization, pageWidth / 2 + 12, y);

  y += 30;
  doc.setFillColor(246, 247, 249);
  doc.rect(48, y, pageWidth - 96, 24, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(16, 17, 20);
  doc.text('MEDICINE', 58, y + 15);
  doc.text('DOSAGE', 210, y + 15);
  doc.text('FREQUENCY', 285, y + 15);
  doc.text('DURATION', 375, y + 15);
  doc.text('TIMING', 455, y + 15);
  y += 36;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  for (const med of rx.medications) {
    if (y > 720) {
      doc.addPage();
      y = 60;
    }
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 17, 20);
    doc.text(med.name, 58, y);
    doc.setFont('helvetica', 'normal');
    doc.text(med.dosage, 210, y);
    doc.text(med.frequency, 285, y);
    doc.text(med.duration, 375, y);
    doc.text(med.timing || 'After food', 455, y);
    if (med.instructions) {
      y += 13;
      doc.setFontSize(9);
      doc.setTextColor(114, 119, 128);
      doc.text(`Note: ${med.instructions}`, 58, y);
      doc.setFontSize(10);
    }
    y += 18;
    doc.setDrawColor(238, 240, 243);
    doc.line(48, y - 6, pageWidth - 48, y - 6);
  }

  const addSection = (title: string, body?: string) => {
    if (!body?.trim()) return;
    y += 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(36, 87, 214);
    doc.text(title, 48, y);
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(16, 17, 20);
    const lines = doc.splitTextToSize(body, pageWidth - 96);
    doc.text(lines, 48, y);
    y += lines.length * 14;
  };

  addSection('DOCTOR SUGGESTIONS', rx.suggestions);
  addSection('LIFESTYLE RECOMMENDATIONS', rx.lifestyle);
  addSection('RECOMMENDED TESTS', rx.recommendedTests);
  if (rx.followUpDate) {
    addSection('FOLLOW-UP DATE', `Recommended follow-up consultation on ${rx.followUpDate}`);
  }

  doc.setFontSize(8.5);
  doc.setTextColor(114, 119, 128);
  doc.text(
    'Issued electronically through Aarogya after licensed doctor approval. In emergencies call 108.',
    48,
    doc.internal.pageSize.getHeight() - 36
  );

  doc.save(`Aarogya-${rx.prescriptionCode}-${rx.patientCode}.pdf`);
}

/**
 * Generates a crisp A4 Digital OP Slip PDF with full Telugu + English glyph rendering
 * by painting onto an offscreen high-DPI canvas using the browser's loaded fonts
 * ("Noto Sans Telugu", "Manrope") and embedding a real opaque-reference QR code.
 */
export async function downloadOpSlipPdf(slip: PrintableOpSlip): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const width = 1240;
  const height = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isTe = slip.language === 'te';
  const font = (size: number, weight = 400) =>
    `${weight} ${size}px "Noto Sans Telugu", "Manrope", system-ui, sans-serif`;

  // Background & brand accent bar
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#2457D6';
  ctx.fillRect(0, 0, width, 24);

  // Header
  ctx.fillStyle = '#101114';
  ctx.font = font(48, 800);
  ctx.fillText(isTe ? 'ఆరోగ్య · డిజిటల్ OP స్లిప్' : 'Aarogya · Digital OP Slip', 80, 116);
  ctx.fillStyle = '#727780';
  ctx.font = font(22, 400);
  ctx.fillText('Rural Telemedicine & Hospital Outpatient System', 80, 152);

  // Big token box top-right
  ctx.fillStyle = '#EAF1FF';
  ctx.beginPath();
  ctx.roundRect(width - 330, 68, 250, 128, 20);
  ctx.fill();
  ctx.fillStyle = '#2457D6';
  ctx.font = font(20, 700);
  ctx.textAlign = 'center';
  ctx.fillText(isTe ? 'టోకెన్ నంబర్' : 'TOKEN NUMBER', width - 205, 108);
  ctx.fillStyle = '#101114';
  ctx.font = font(60, 800);
  ctx.fillText(slip.tokenNumber || '---', width - 205, 174);
  ctx.textAlign = 'left';

  // Divider
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(80, 232);
  ctx.lineTo(width - 80, 232);
  ctx.stroke();

  // Reference strip
  const drawField = (label: string, value: string, x: number, y: number, color = '#101114') => {
    ctx.fillStyle = '#727780';
    ctx.font = font(18, 600);
    ctx.fillText(label.toUpperCase(), x, y);
    ctx.fillStyle = color;
    ctx.font = font(26, 700);
    ctx.fillText(value || '—', x, y + 34);
  };

  drawField('OP Number', slip.opNumber || 'Pending Approval', 80, 286, '#2457D6');
  drawField('Booking ID', slip.bookingId || '—', 460, 286);
  drawField('Status', String(slip.bookingStatus || 'CONFIRMED').replace(/_/g, ' ').toUpperCase(), 840, 286, '#0F766E');

  // Card helper
  const drawCard = (title: string, y: number, h: number, rows: Array<[string, string]>) => {
    ctx.fillStyle = '#F6F7F9';
    ctx.beginPath();
    ctx.roundRect(80, y, width - 160, h, 24);
    ctx.fill();
    ctx.fillStyle = '#2457D6';
    ctx.font = font(20, 700);
    ctx.fillText(title, 120, y + 48);

    let ry = y + 96;
    rows.forEach(([k, v]) => {
      ctx.fillStyle = '#727780';
      ctx.font = font(21, 500);
      ctx.fillText(k, 120, ry);
      ctx.fillStyle = '#101114';
      ctx.font = font(23, 700);
      ctx.fillText(v || '—', 420, ry);
      ry += 48;
    });
  };

  drawCard(isTe ? 'రోగి వివరాలు / PATIENT DETAILS' : 'PATIENT DETAILS', 376, 250, [
    ['Name', slip.patientName],
    ['Patient ID', slip.patientCode],
    ['Age / Gender', `${slip.patientAge ?? '—'} yrs${slip.patientGender ? ` · ${slip.patientGender}` : ''}`],
  ]);

  drawCard(isTe ? 'ఆసుపత్రి & వైద్యుల వివరాలు / HOSPITAL & DOCTOR' : 'HOSPITAL & DOCTOR DETAILS', 658, 300, [
    ['Hospital', slip.hospitalName],
    ['Address', (slip.hospitalAddress || 'Registered participating hospital').slice(0, 56)],
    ['Department', slip.department || slip.doctorSpecialization || 'General Medicine'],
    ['Doctor', slip.doctorName],
  ]);

  const feeLabel =
    typeof slip.consultationFee === 'number' && slip.consultationFee > 0
      ? `INR ${slip.consultationFee} (Not Collected Yet)`
      : 'Free / Govt. Clinic (Not Collected)';

  drawCard(isTe ? 'అపాయింట్‌మెంట్ వివరాలు / APPOINTMENT DETAILS' : 'APPOINTMENT DETAILS', 990, 290, [
    ['Date', slip.slotDate],
    ['Reporting Time', `${slip.reportingTime || slip.slotTime} IST`],
    ['OP Fee', feeLabel],
    ['Payment Status', slip.paymentStatus === 'PAID' ? 'Paid' : 'Not Collected'],
  ]);

  // QR Check-In block
  ctx.strokeStyle = '#E5E7EB';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(80, 1320, width - 160, 290, 24);
  ctx.stroke();

  if (slip.qrReference) {
    const qrDataUrl = await QRCode.toDataURL(slip.qrReference, {
      margin: 1,
      width: 240,
      color: { dark: '#101114', light: '#FFFFFF' },
    });
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('QR load failed'));
      img.src = qrDataUrl;
    });
    ctx.drawImage(img, 120, 1352, 226, 226);
  }

  ctx.fillStyle = '#101114';
  ctx.font = font(28, 800);
  ctx.fillText(isTe ? 'ఆసుపత్రి QR చెక్-ఇన్' : 'Hospital QR Check-In', 388, 1412);
  ctx.fillStyle = '#727780';
  ctx.font = font(21, 400);
  ctx.fillText('Present this slip at the participating hospital OP desk.', 388, 1456);
  ctx.fillText('QR stores only an opaque check-in code (no medical data).', 388, 1492);
  ctx.fillStyle = '#2457D6';
  ctx.font = font(24, 700);
  ctx.fillText(`Ref: ${slip.qrReference || slip.opNumber || 'PENDING'}`, 388, 1546);

  // Footer
  ctx.fillStyle = '#727780';
  ctx.font = font(18, 400);
  ctx.fillText(
    'Please arrive 15 minutes before your reporting time. For medical emergencies, call 108 immediately.',
    80,
    1686
  );

  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const imgData = canvas.toDataURL('image/png');
  pdf.addImage(imgData, 'PNG', 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
  pdf.save(`Aarogya-OP-Slip-${slip.opNumber || slip.bookingId || 'Booking'}.pdf`);
}
