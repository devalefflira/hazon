import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { celulasRelatorio, colunasRelatorio } from './relatorioInventario';
import type { FormatoRelatorio, LinhaRelatorioInventario } from './relatorioInventario';

export function gerarPdfRelatorioInventario(
  empresa: string, formato: FormatoRelatorio, resumo: string[], linhas: LinhaRelatorioInventario[]
) {
  const doc = new jsPDF({ orientation: 'landscape', format: 'a4' });
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  const titulo = formato === 'agregado' ? 'Inventário agregado por produto' : 'Relatório por inventário';
  doc.setFontSize(10).setFont('helvetica', 'bold');
  const empresaLinhas: string[] = doc.splitTextToSize(empresa, largura - 20);
  const cabecalho = 24 + 4 * (empresaLinhas.length - 1);
  const emitido = new Date().toLocaleString('pt-BR');
  const opcoes = {
    margin: { top: cabecalho + 4, right: 10, bottom: 13, left: 10 },
    styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak' as const },
    headStyles: { fillColor: '#09797a' }
  };

  autoTable(doc, { ...opcoes, head: [['Filtros e totais']], body: resumo.map(texto => [texto]) });
  autoTable(doc, {
    ...opcoes,
    head: [colunasRelatorio(formato)],
    body: linhas.map(celulasRelatorio),
    rowPageBreak: 'avoid',
    columnStyles: formato === 'agregado' ? { 0: { cellWidth: 131 } } : { 1: { cellWidth: 68 } }
  });

  for (let pagina = 1; pagina <= doc.getNumberOfPages(); pagina++) {
    doc.setPage(pagina);
    doc.setFillColor('#09797a').rect(0, 0, largura, cabecalho, 'F');
    doc.setTextColor('#ffffff').setFont('helvetica', 'bold').setFontSize(14).text(titulo, 10, 9);
    doc.setFontSize(10).text(empresaLinhas, 10, 16);
    doc.setFont('helvetica', 'normal').setFontSize(8).text(`Emitido em ${emitido}`, largura - 10, cabecalho - 4, { align: 'right' });
    doc.setTextColor('#334155').text(`${pagina} / ${doc.getNumberOfPages()}`, largura - 10, altura - 6, { align: 'right' });
  }
  doc.save(formato === 'agregado' ? 'Inventario_Agregado.pdf' : 'Relatorio_Por_Inventario.pdf');
}
