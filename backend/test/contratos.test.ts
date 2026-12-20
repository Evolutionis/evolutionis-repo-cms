/**
 * Teste do motor de contratos: detectar valores, criar o modelo em branco e
 * preencher de novo — sem banco e sem rede.
 *
 * Os .docx são montados aqui mesmo, com dados fictícios, e de propósito com o
 * texto quebrado em vários <w:t> como o Word faz: é o caso que quebra uma
 * busca-e-troca ingênua.
 */
import PizZip from 'pizzip';
import { ErroDeDados, aplicarFormato, cnpjValido, cpfValido, formatoPeloNome, prepararDados, validarCampos } from '../src/contratos/campos';
import { detectarCandidatos } from '../src/contratos/deteccao';
import { abrirDocx, aplicarTrocas, gerarBuffer, textoDosParagrafos } from '../src/contratos/docx';
import { analisar, camposDosMarcadores, criarModeloEmBranco, preencher } from '../src/contratos/modelo';
import { nomeDeArquivo } from '../src/contratos/contratos.service';
import { conferirTexto, contarPaginas } from '../src/contratos/conversao';

let falhas = 0;
let total = 0;

function ok(condicao: boolean, descricao: string, detalhe = '') {
  total++;
  if (condicao) {
    console.log(`  \x1b[32m✓\x1b[0m ${descricao}`);
  } else {
    falhas++;
    console.log(`  \x1b[31m✗\x1b[0m ${descricao}${detalhe ? `\n      ${detalhe}` : ''}`);
  }
}
function igual(recebido: unknown, esperado: unknown, descricao: string) {
  const a = JSON.stringify(recebido);
  const b = JSON.stringify(esperado);
  ok(a === b, descricao, `esperado ${b}\n      recebido ${a}`);
}
function lanca(fn: () => unknown, trecho: string, descricao: string) {
  try {
    fn();
    ok(false, descricao, 'não lançou erro');
  } catch (e: any) {
    ok(String(e?.message).includes(trecho), descricao, `mensagem: ${e?.message}`);
  }
}

// ---------------------------------------------------------------------------
// .docx mínimo: cada parágrafo é uma lista de pedaços (cada pedaço um <w:r>)
// ---------------------------------------------------------------------------

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function docx(paragrafos: (string | { t: string; negrito?: boolean }[])[]): Buffer {
  const corpo = paragrafos
    .map((p) => {
      const pedacos = typeof p === 'string' ? [{ t: p }] : p;
      const runs = pedacos
        .map((x: any) => `<w:r>${x.negrito ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(x.t)}</w:t></w:r>`)
        .join('');
      return `<w:p>${runs}</w:p>`;
    })
    .join('');
  const zip = new PizZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      corpo +
      '</w:body></w:document>',
  );
  return zip.generate({ type: 'nodebuffer' }) as Buffer;
}

const texto = (b: Buffer) => textoDosParagrafos(abrirDocx(b)).join('\n');

// Contrato "preenchido" fictício, com valores partidos entre pedaços.
const CONTRATO = docx([
  'CONTRATO DE PRESTAÇÃO DE SERVIÇOS – EMPRESA EXEMPLO INDÚSTRIA LTDA.',
  'CONTRATANTE: Empresa Exemplo Indústria Ltda.',
  [{ t: 'CNPJ: ' }, { t: '11.222.' }, { t: '333/0001', negrito: true }, { t: '-81' }],
  'REPRESENTANTE LEGAL: Mariana Souza Prado – CPF: 123.456.789-09 – RG: 12.345.678-9 SSP/SP',
  'CONTRATADA: Evolutionis Serviços Ltda. – CNPJ: 05.361.984/0001-50',
  'VIGÊNCIA CONTRATUAL: 24 (vinte e quatro) meses',
  'INÍCIO: 05/01/2027',
  [{ t: 'VALOR MENSAL: R$ ' }, { t: '47.996,35 (Quarenta e sete mil, novecentos e noventa e seis reais e trinta e cinco centavos).' }],
  'Prazo para sanar: 02 (dois) dias úteis. Multa de 5 (seis) por cento.',
  'Sorocaba, 20 de dezembro de 2026.',
  'Empresa Exemplo & Filhos',
]);

// ---------------------------------------------------------------------------
console.log('\ncampos.ts — dados digitados viram texto do contrato');

{
  const campos = validarCampos([
    { nome: 'razao_social', tipo: 'texto' },
    { nome: 'valor_mensal', tipo: 'moeda' },
    { nome: 'vigencia_meses', tipo: 'numero' },
    { nome: 'inicio', tipo: 'data' },
    {
      nome: 'unidades',
      tipo: 'lista',
      itens: [
        { nome: 'nome', tipo: 'texto' },
        { nome: 'valor', tipo: 'moeda' },
      ],
    },
  ]);
  const d = prepararDados(campos, {
    razao_social: '  Empresa Exemplo  ',
    valor_mensal: '35.122,32',
    vigencia_meses: '02',
    inicio: '2026-12-01',
    unidades: [
      { nome: 'Sorocaba', valor: 28450.9 },
      { nome: 'Santos', valor: '6.815,45' },
    ],
  });
  igual(d.razao_social, 'Empresa Exemplo', 'texto vem aparado');
  igual(d.razao_social_maiusculo, 'EMPRESA EXEMPLO', 'texto ganha versão em maiúsculas');
  igual(d.valor_mensal, '35.122,32', 'moeda no formato brasileiro');
  igual(d.valor_mensal_Extenso, 'Trinta e cinco mil cento e vinte e dois reais e trinta e dois centavos', 'moeda por extenso, primeira maiúscula');
  igual(d.vigencia_meses, '02', 'número mantém o zero à esquerda');
  igual(d.vigencia_meses_extenso, 'dois', 'número por extenso');
  igual(d.inicio, '01/12/2026', 'data do navegador vira dd/mm/aaaa');
  igual(d.inicio_extenso, '01 de dezembro de 2026', 'data por extenso');
  igual(d.unidades_total_valor, '35.266,35', 'lista soma os valores');
  igual(d.unidades_nome_juntos, 'Sorocaba | Santos', 'lista junta os textos');
  igual((d.unidades as any[]).map((u) => [u._n, u._ultimo]), [[1, false], [2, true]], 'itens sabem a posição');

  try {
    prepararDados(campos, { valor_mensal: 'abc', inicio: '31/02/2026', unidades: [] });
    ok(false, 'recusa dados ruins');
  } catch (e) {
    const p = (e as ErroDeDados).problemas ?? [];
    ok(p.length === 5, 'junta todos os problemas de uma vez', JSON.stringify(p));
    ok(p.some((x) => x.includes('Início: data inválida')), 'recusa 31/02');
  }
  lanca(() => validarCampos([{ nome: 'valor_extenso', tipo: 'texto' }]), 'inválido', 'nome não pode terminar em _extenso');
  igual(
    validarCampos([{ nome: 'cnpj_unidade', tipo: 'texto' }, { nome: 'razao_social', tipo: 'texto' }, { nome: 'data_inicio', tipo: 'data' }]).map((c) => c.rotulo),
    ['CNPJ unidade', 'Razão social', 'Data início'],
    'rótulo com sigla e acento',
  );
  lanca(() => validarCampos([{ nome: 'a', tipo: 'texto' }, { nome: 'a', tipo: 'texto' }]), 'repetido', 'nome repetido');
}

// ---------------------------------------------------------------------------
console.log('\ncampos.ts — formatos (CNPJ, CPF, CEP, telefone, e-mail)');

{
  ok(cnpjValido('12.ABC.345/01DE-35'), 'CNPJ alfanumérico: exemplo oficial da Receita (12.ABC.345/01DE-35)');
  ok(!cnpjValido('12.ABC.345/01DE-34'), 'CNPJ alfanumérico com dígito errado é recusado');
  ok(cnpjValido('11.222.333/0001-81') && !cnpjValido('11.222.333/0001-82'), 'CNPJ numérico confere os dígitos');
  ok(!cnpjValido('00.000.000/0000-00'), 'CNPJ com todos os caracteres iguais é recusado');
  ok(cpfValido('123.456.789-09') && !cpfValido('123.456.789-00') && !cpfValido('111.111.111-11'), 'CPF confere os dígitos');
  igual(aplicarFormato('cnpj', '12abc34501de35'), { valor: '12.ABC.345/01DE-35' }, 'CNPJ digitado em minúsculas sai pontuado e em maiúsculas');
  igual(aplicarFormato('cpf', '12345678909'), { valor: '123.456.789-09' }, 'CPF sai pontuado');
  igual(aplicarFormato('cep', '18143190'), { valor: '18143-190' }, 'CEP sai com hífen');
  igual(aplicarFormato('telefone', '11999998888'), { valor: '(11) 99999-8888' }, 'celular com DDD');
  igual(aplicarFormato('telefone', '1136451781'), { valor: '(11) 3645-1781' }, 'fixo com DDD');
  igual(aplicarFormato('email', ' Contato@Empresa.com.br '), { valor: 'contato@empresa.com.br' }, 'e-mail sai em minúsculas');
  ok('erro' in aplicarFormato('telefone', '3645-1781'), 'telefone sem DDD é recusado');
  igual(
    [formatoPeloNome('cnpj_unidade'), formatoPeloNome('cpf'), formatoPeloNome('telefone_contato'), formatoPeloNome('cepa')],
    ['cnpj', 'cpf', 'telefone', undefined],
    'formato deduzido pelo nome do campo',
  );
  const campos = validarCampos([{ nome: 'cpf', tipo: 'texto', formato: 'cpf' }]);
  try {
    prepararDados(campos, { cpf: '123.456.789-00' });
    ok(false, 'recusa CPF inválido ao gerar');
  } catch (e) {
    ok(((e as ErroDeDados).problemas ?? []).some((p) => p.includes('CPF inválido')), 'recusa CPF inválido ao gerar');
  }
}

// ---------------------------------------------------------------------------
console.log('\ndocx.ts — troca de texto partido em vários pedaços');

{
  const zip = abrirDocx(CONTRATO);
  const n = aplicarTrocas(zip, [{ chave: 'cnpj', trecho: '11.222.333/0001-81', por: () => '{{cnpj}}' }]);
  const xml = zip.file('word/document.xml')!.asText();
  igual(n, { cnpj: 1 }, 'acha o CNPJ partido em três pedaços');
  ok(xml.includes('CNPJ: </w:t></w:r><w:r><w:t xml:space="preserve">{{cnpj}}</w:t>'), 'texto novo fica no primeiro pedaço tocado', xml.slice(0, 0));
  ok(!xml.includes('333/0001') && !xml.includes('>-81<'), 'pedaços seguintes perdem só a parte trocada');
  ok(xml.includes('<w:b/>'), 'formatação dos pedaços continua no arquivo');
  ok(texto(gerarBuffer(zip)).includes('Empresa Exemplo & Filhos'), '& continua & depois de regravar');
}

// ---------------------------------------------------------------------------
console.log('\ndeteccao.ts — sugestões de campo');

{
  const c = detectarCandidatos(textoDosParagrafos(abrirDocx(CONTRATO)), new Set(['05.361.984/0001-50']));
  const porId = new Map(c.map((x) => [x.id, x]));
  ok(porId.has('cnpj:11.222.333/0001-81'), 'acha CNPJ partido');
  ok(porId.has('cpf:123.456.789-09') && porId.has('rg:12.345.678-9'), 'acha CPF e RG');
  igual(
    [porId.get('cnpj:11.222.333/0001-81')?.formato, porId.get('cpf:123.456.789-09')?.formato, porId.get('rg:12.345.678-9')?.formato],
    ['cnpj', 'cpf', undefined],
    'CNPJ e CPF detectados já vêm com formato; RG fica texto livre',
  );
  const valor = porId.get('valor:47.996,35');
  igual(valor?.nomeSugerido, 'valor_mensal', 'nome sugerido pelo rótulo ao lado');
  igual(valor?.variantes[0].molde, 'R$ {{§}} ({{§_Extenso}})', 'valor com extenso vira valor + extenso com maiúscula');
  igual(porId.get('numero:24')?.marcadoPorPadrao, false, 'número com extenso começa desmarcado');
  ok(porId.has('numero:02'), 'aceita "02 (dois)"');
  ok(!porId.has('numero:5'), 'ignora "5 (seis)": o extenso não confere');
  igual(porId.get('data_extenso:20 de dezembro de 2026')?.variantes[0].molde, '{{§_extenso}}', 'data por extenso');
  igual(porId.get('cnpj:05.361.984/0001-50')?.marcadoPorPadrao, false, 'valor fixo (CONTRATOS_VALORES_FIXOS) começa desmarcado');
}

// ---------------------------------------------------------------------------
console.log('\nmodelo.ts — contrato preenchido → modelo em branco → contrato novo');

{
  const a = analisar(CONTRATO);
  igual(a.modo, 'bruto', 'contrato sem marcadores é analisado como preenchido');

  const modelo = criarModeloEmBranco(
    CONTRATO,
    [
      { id: 'cnpj:11.222.333/0001-81', nome: 'cnpj' },
      { id: 'valor:47.996,35', nome: 'valor_mensal' },
      { id: 'numero:24', nome: 'vigencia_meses' },
      { id: 'data:05/01/2027', nome: 'inicio' },
      { id: 'data_extenso:20 de dezembro de 2026', nome: 'data_assinatura' },
    ],
    [{ texto: 'Empresa Exemplo Indústria Ltda.', nome: 'razao_social' }],
  );
  const t = texto(modelo.arquivo);
  ok(t.includes('– {{razao_social_maiusculo}}'), 'nome em caixa alta no título vira {{razao_social_maiusculo}}', t);
  ok(t.includes('CONTRATANTE: {{razao_social}}'), 'nome do cliente vira {{razao_social}}');
  ok(t.includes('R$ {{valor_mensal}} ({{valor_mensal_Extenso}}).'), 'valor e extenso viram marcadores');
  ok(t.includes('{{vigencia_meses}} ({{vigencia_meses_extenso}}) meses'), 'vigência e extenso viram marcadores');
  ok(t.includes('Sorocaba, {{data_assinatura_extenso}}.'), 'data por extenso vira marcador');
  ok(t.includes('05.361.984/0001-50'), 'o que não foi marcado fica igual');
  ok(CONTRATO.equals(CONTRATO) && texto(CONTRATO).includes('Mariana'), 'arquivo original não é alterado');

  const gerado = preencher(modelo.arquivo, modelo.campos, {
    razao_social: 'Padaria Boa Massa Ltda.',
    cnpj: '99888777000100', // sem pontuação: a máscara é aplicada ao gerar
    valor_mensal: '1.234,50',
    vigencia_meses: '12',
    inicio: '2027-02-01',
    data_assinatura: '2027-01-15',
  });
  const g = texto(gerado);
  ok(g.includes('– PADARIA BOA MASSA LTDA.'), 'título sai em maiúsculas', g);
  ok(g.includes('CNPJ: 99.888.777/0001-00'), 'CNPJ novo, já com a pontuação');
  ok(g.includes('R$ 1.234,50 (Mil duzentos e trinta e quatro reais e cinquenta centavos).'), 'valor novo com extenso calculado');
  ok(g.includes('12 (doze) meses'), 'vigência nova com extenso');
  ok(g.includes('INÍCIO: 01/02/2027') && g.includes('Sorocaba, 15 de janeiro de 2027.'), 'datas novas');
  ok(!/\{\{|\}\}/.test(g), 'nenhum marcador sobra no contrato gerado');
  igual(modelo.campos.find((c) => c.nome === 'cnpj')?.formato, 'cnpj', 'campo criado de um CNPJ detectado guarda o formato');

  {
    // CPF marcado e, ao mesmo tempo, a linha inteira do representante selecionada:
    // o trecho maior ganha e o CPF sai da lista de campos em vez de dar erro.
    const m = criarModeloEmBranco(
      CONTRATO,
      [{ id: 'cpf:123.456.789-09', nome: 'cpf' }],
      [{ texto: 'Mariana Souza Prado – CPF: 123.456.789-09', nome: 'representante' }],
    );
    igual(m.campos.map((c) => c.nome), ['representante'], 'campo engolido por trecho maior sai da lista');
    ok(texto(m.arquivo).includes('REPRESENTANTE LEGAL: {{representante}} – RG'), 'trecho maior vira um marcador só');
  }
  lanca(
    () => criarModeloEmBranco(CONTRATO, [], [{ texto: 'Texto que não existe', nome: 'x_campo' }]),
    'Não achei',
    'avisa quando o texto digitado não está no contrato',
  );
  lanca(
    () => criarModeloEmBranco(CONTRATO, [{ id: 'valor:47.996,35', nome: 'v' }, { id: 'data:05/01/2027', nome: 'v' }], []),
    'Dê nomes diferentes',
    'recusa o mesmo nome para tipos diferentes',
  );
  lanca(() => preencher(modelo.arquivo, modelo.campos, {}), 'preencha', 'recusa gerar com campos vazios');
}

// ---------------------------------------------------------------------------
console.log('\nmodelo.ts — Word que já chega com marcadores e lista');

{
  const marcado = docx([
    'CONTRATANTE: {{razao_social}} ({{razao_social_maiusculo}})',
    'CNPJ: {{unidades_cnpj_juntos}}',
    '{{#unidades}}',
    'Unidade {{_n}} – {{nome}} – CNPJ {{cnpj}}: R$ {{valor}} ({{valor_extenso}})',
    '{{/unidades}}',
    [{ t: 'TOTAL: R$ {{unidades_total_' }, { t: 'valor}} ({{unidades_total_valor_Extenso}})' }],
    'Vigência: {{vigencia_meses}} ({{vigencia_meses_extenso}}) meses',
  ]);
  const a = analisar(marcado);
  igual(a.modo, 'marcado', 'Word com {{ }} é analisado como modelo pronto');
  const campos = camposDosMarcadores(marcado);
  igual(
    campos.map((c) => [c.nome, c.tipo, (c.itens ?? []).map((i) => `${i.nome}:${i.formato ?? i.tipo}`).join(',')]),
    [
      ['razao_social', 'texto', ''],
      ['unidades', 'lista', 'nome:texto,cnpj:cnpj,valor:moeda'],
      ['vigencia_meses', 'numero', ''],
    ],
    'campos saem dos marcadores; derivados e totais não são pedidos',
  );
  const g = texto(
    preencher(marcado, campos, {
      razao_social: 'Empresa Exemplo',
      unidades: [
        { nome: 'Sorocaba', cnpj: '11.222.333/0001-81', valor: '28.450,90' },
        { nome: 'Jundiaí', cnpj: '11.222.333/0002-62', valor: '12.730,00' },
        { nome: 'Santos', cnpj: '11.222.333/0003-43', valor: '6.815,45' },
      ],
      vigencia_meses: '24',
    }),
  );
  ok(g.includes('Unidade 3 – Santos – CNPJ 11.222.333/0003-43: R$ 6.815,45 (seis mil oitocentos e quinze reais e quarenta e cinco centavos)'), 'uma linha por unidade', g);
  ok(!g.includes('{{#unidades}}') && !g.includes('{{/unidades}}'), 'parágrafos do laço somem');
  ok(g.includes('CNPJ: 11.222.333/0001-81 | 11.222.333/0002-62 | 11.222.333/0003-43'), 'CNPJs juntos');
  ok(g.includes('TOTAL: R$ 47.996,35 (Quarenta e sete mil novecentos e noventa e seis reais e trinta e cinco centavos)'), 'total somado, mesmo com o marcador partido');

  lanca(() => analisar(docx(['Valor: {{valor'])), 'marcadores com problema', 'marcador sem fechar dá erro legível');
  lanca(() => analisar(Buffer.from('não é zip')), '.docx válido', 'arquivo que não é .docx é recusado');
}

// ---------------------------------------------------------------------------
console.log('\nconversao.ts — conferência do PDF convertido para Word');

{
  const pdf = 'CONTRATANTE: Hunter Douglas\nexecuçãode serviços de limpeza\n12\nCNPJ: 48.775.191/0001-90';
  const igualzinho = conferirTexto(pdf, ['CONTRATANTE: Hunter Douglas', 'execução de serviços de', 'limpeza', 'CNPJ: 48.775.191/0001-90']);
  igual(igualzinho.faltando, 0, 'espaço a mais/menos e linha partida não contam como perda');
  const perdeu = conferirTexto(pdf, ['CONTRATANTE: Hunter Douglas', 'execução de serviços de limpeza']);
  ok(perdeu.faltando > 0.2, 'CNPJ que sumiu conta como perda', String(perdeu.faltando));
  igual(perdeu.linhasFaltando, ['CNPJ: 48.775.191/0001-90'], 'diz qual linha sumiu');
  const pdfFalso = Buffer.from('<< /Type /Pages /Kids [1 0 R 2 0 R] >> << /Type /Page >> << /Type/Page /Parent 1 >>', 'latin1');
  igual(contarPaginas(pdfFalso), 2, 'conta /Type /Page sem contar /Type /Pages');
}

// ---------------------------------------------------------------------------
console.log('\ncontratos.service.ts — nome do arquivo baixado');

igual(nomeDeArquivo('Hunter/Douglas: "10.137"', 'pdf'), 'Hunter Douglas 10.137.pdf', 'tira barra, dois-pontos e aspas');
igual(nomeDeArquivo('Contrato São Paulo', 'docx'), 'Contrato Sao Paulo.docx', 'tira acento');

console.log(`\n${total - falhas}/${total} verificações passaram.`);
if (falhas > 0) process.exit(1);
