import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { InventarioAtivo, ItemInventariado } from '../types/inventario';
import { descreverEscopo } from './escopoInventario';
import {
  agruparItens, custoDoItem, custoUnitario, dataBrasileira, descreverQuantidades, horaLocal,
  numeroColeta, resumirItens, valorEstoque
} from './contagemInventario';

interface DadosRelatorio {
  coleta: InventarioAtivo;
  itens: ItemInventariado[];
}

export function gerarPdfInventario(empresa: string, coletas: DadosRelatorio[]) {
  const consolidado = coletas.length > 1;
  const doc = new jsPDF({ orientation: 'landscape', format: 'a4' });
  const titulo = consolidado ? 'Inventário consolidado' : `Inventário ${coletas[0].coleta.codigo_customizado}`;
  const itens = coletas.flatMap(({ coleta, itens: linhas }) => linhas.map(item => ({ ...item, coleta })));
  const resumo = resumirItens(itens);
  const largura = doc.internal.pageSize.getWidth();
  const altura = doc.internal.pageSize.getHeight();
  const empresaFormatada: string[] = doc.splitTextToSize(empresa, largura - 20);
  const margemSuperior = 24 + 5 * empresaFormatada.length;
  const registro = new Date().toLocaleString('pt-BR');

  const cabecalho = () => {
    doc.setFillColor('#09797a');
    doc.rect(0, 0, largura, margemSuperior - 5, 'F');
    doc.setTextColor('#ffffff');
    doc.setFont('helvetica', 'bold').setFontSize(15);
    doc.text(titulo, 10, 10);
    doc.setFontSize(10);
    doc.text(empresaFormatada, 10, 17);
    doc.setFont('helvetica', 'normal').setFontSize(9);
    doc.text(`Emitido em ${registro}`, 10, margemSuperior - 9);
  };

  const opcoes = {
    margin: { top: margemSuperior, right: 10, bottom: 13, left: 10 },
    styles: { fontSize: 8, cellPadding: 2, overflow: 'linebreak' as const },
    headStyles: { fillColor: '#09797a' }
  };

  const resumoGeral = [
    `${coletas.length} coleta(s) | ${new Set(itens.map(item => item.produto_id)).size} produto(s) | ${itens.length} linha(s)`,
    `Quantidade: ${descreverQuantidades(resumo.quantidades)}`,
    `Valor a custo${resumo.semCusto ? ' (parcial)' : ''}: ${valorEstoque.format(resumo.total)}`,
    ...(resumo.semCusto ? [`${resumo.semCusto} linha(s) sem custo cadastrado.`] : []),
    ...(resumo.comCustoAtual ? [`${resumo.comCustoAtual} linha(s) antigas com custo atual do catálogo.`] : [])
  ];

  autoTable(doc, {
    ...opcoes,
    head: [['Resumo da posição de estoque']],
    body: resumoGeral.map(texto => [texto])
  });

  autoTable(doc, {
    ...opcoes,
    head: [['Coleta', 'Data e hora', 'Operador', 'Escopo', 'Locais contados', 'Valor a custo']],
    body: coletas.map(({ coleta, itens: linhas }) => {
      const departamento = coleta.departamento;
      const secao = coleta.secao;
      const escopo = departamento && secao ? descreverEscopo({ departamento, secao, categoria: coleta.categoria }) : 'Geral';
      const locais = [...new Set(linhas.map(item => item.locais_captura?.nome ?? 'Indisponível'))].sort();
      const total = resumirItens(linhas);
      return [
        coleta.codigo_customizado, `${dataBrasileira(coleta.data_registro)} · ${horaLocal(coleta.data_registro, coleta.hora_registro)}`,
        coleta.usuarios?.nome ?? 'Não informado', escopo, locais.join(', ') || '—',
        `${valorEstoque.format(total.total)}${total.semCusto ? ' (parcial)' : ''}`
      ];
    })
  });

  if (consolidado) {
    const porProduto = new Map<string, typeof itens>();
    agruparItens(itens).forEach(([, grupo]) => grupo.itens.forEach(item => {
      const linhas = porProduto.get(item.produto_id) ?? [];
      linhas.push(item);
      porProduto.set(item.produto_id, linhas);
    }));
    autoTable(doc, {
      ...opcoes,
      head: [['Totais por produto', 'Cód. / EAN', 'Quantidade total', 'Valor a custo']],
      body: [...porProduto.values()].map(linhas => {
        const produto = linhas[0].produtos;
        const total = resumirItens(linhas);
        return [
          produto?.descricao ?? 'Produto indisponível', [produto?.codprod, produto?.codbarra].filter(Boolean).join(' / '),
          descreverQuantidades(total.quantidades), `${valorEstoque.format(total.total)}${total.semCusto ? ' (parcial)' : ''}`
        ];
      })
    });
  }

  autoTable(doc, {
    ...opcoes,
    head: [['Coleta', 'Produto / códigos', 'Local', 'Lote / validade', 'Contagem', 'Qtd. base', 'Custo unit.', 'Valor a custo']],
    columnStyles: { 0: { cellWidth: 26 }, 1: { cellWidth: 84 }, 2: { cellWidth: 31 }, 3: { cellWidth: 31 } },
    body: agruparItens(itens).flatMap(([, grupo]) => [
      [{ content: grupo.caminho.join(' › '), colSpan: 8, styles: { fillColor: '#e6f4f3', fontStyle: 'bold' as const } }],
      ...grupo.itens.map(item => {
        const custo = custoDoItem(item);
        return [
          item.coleta.codigo_customizado,
          [item.produtos?.descricao ?? 'Produto indisponível', [item.produtos?.codprod, item.produtos?.codbarra].filter(Boolean).join(' / ')].filter(Boolean).join('\n'),
          item.locais_captura?.nome ?? 'Indisponível',
          [item.lote || '—', item.data_validade ? dataBrasileira(item.data_validade) : '—'].join('\n'),
          item.forma_contagem === 'Unidade' ? 'Unidade'
            : `${numeroColeta.format(item.quantidade_informada ?? 0)} ${item.forma_contagem} × ${numeroColeta.format(item.fator_conversao ?? 0)}`,
          `${numeroColeta.format(item.quantidade_contabilizada)} ${item.produtos?.unidade || 'UN'}`,
          custo === null ? 'Sem custo' : custoUnitario.format(custo),
          custo === null ? '—' : valorEstoque.format(item.quantidade_contabilizada * custo)
        ];
      })
    ])
  });

  for (let pagina = 1; pagina <= doc.getNumberOfPages(); pagina++) {
    doc.setPage(pagina);
    cabecalho();
    doc.setTextColor('#334155').setFontSize(8);
    doc.text(`${pagina} / ${doc.getNumberOfPages()}`, largura - 10, altura - 6, { align: 'right' });
  }

  doc.save(consolidado ? 'Inventario_Consolidado.pdf' : `${coletas[0].coleta.codigo_customizado}.pdf`);
}
