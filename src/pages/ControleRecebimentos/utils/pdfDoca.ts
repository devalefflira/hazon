import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AgendamentoPosicionado } from '../types';
import { COLUNAS_MURAL, linhaMural, registroDoca } from './doca';

export function baixarPdfDoca(empresa: string, recorte: string, itens: AgendamentoPosicionado[]) {
  const doc = new jsPDF({ orientation: 'landscape', format: 'a4' });
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  doc.setFontSize(11).setFont('helvetica', 'normal');
  const textoCabecalho: string[] = doc.splitTextToSize(`${empresa} · ${recorte}\nEmitido em ${registroDoca(new Date().toISOString())}`, largura - 24);
  const cabecalho = 18 + textoCabecalho.length * 5;
  autoTable(doc, {
    margin: { top: cabecalho + 3, left: 12, right: 12, bottom: 13 },
    head: [COLUNAS_MURAL],
    body: itens.map(linhaMural),
    styles: { fontSize: 11, cellPadding: 3, overflow: 'linebreak' },
    headStyles: { fillColor: '#09797a' },
    rowPageBreak: 'avoid',
    columnStyles: { 0: { cellWidth: 20 }, 1: { cellWidth: 52 }, 2: { cellWidth: 36 }, 4: { cellWidth: 35 } }
  });
  for (let pagina = 1; pagina <= doc.getNumberOfPages(); pagina++) {
    doc.setPage(pagina);
    doc.setFillColor('#09797a').rect(0, 0, largura, cabecalho, 'F');
    doc.setFont('helvetica', 'bold').setTextColor('#ffffff').setFontSize(19).text('Recebimentos da doca', 12, 12);
    doc.setFont('helvetica', 'normal').setFontSize(11).text(textoCabecalho, 12, 20);
    doc.setTextColor('#334155').setFontSize(9).text(`${pagina} / ${doc.getNumberOfPages()}`, largura - 12, altura - 6, { align: 'right' });
  }
  doc.save('Recebimentos_da_doca.pdf');
}
