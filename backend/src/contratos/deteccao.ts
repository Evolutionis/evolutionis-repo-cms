/**
 * Acha no texto de um contrato os valores que costumam mudar de um cliente
 * para outro (CNPJ, CPF, valores, datas…) e sugere um nome de campo para cada.
 *
 * É só sugestão: quem decide o que vira campo é o operador, na tela. Por isso
 * a detecção é determinística — a mesma entrada gera os mesmos ids — e o
 * backend roda tudo de novo na hora de criar o modelo, em vez de confiar em
 * trechos vindos do navegador.
 */
import { FormatoCampo, TipoCampo, numeroPorExtenso, slug } from './campos';

export interface Variante {
  /** Texto exato como está no contrato. */
  trecho: string;
  /** O que entra no lugar; "§" vira o nome do campo. */
  molde: string;
}

export interface Candidato {
  id: string;
  tipo: Exclude<TipoCampo, 'lista'>;
  /** Máscara/validação do campo no formulário (cnpj, cpf…). */
  formato?: FormatoCampo;
  /** Como o valor é mostrado na tela. */
  valor: string;
  rotuloTipo: string;
  nomeSugerido: string;
  ocorrencias: number;
  contexto: string;
  marcadoPorPadrao: boolean;
  variantes: Variante[];
}

const MESES = 'janeiro|fevereiro|março|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro';

interface Achado {
  id: string;
  tipo: Candidato['tipo'];
  formato?: FormatoCampo;
  rotuloTipo: string;
  valor: string;
  base: string; // nome padrão do tipo (cnpj, valor…)
  variante: Variante;
  paragrafo: number;
  posicao: number;
  marcado: boolean;
}

type Regra = (texto: string, paragrafo: number) => Achado[];

function todos(re: RegExp, texto: string): RegExpExecArray[] {
  const out: RegExpExecArray[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) out.push(m);
  return out;
}

const simples = (
  re: RegExp,
  tipo: Candidato['tipo'],
  rotuloTipo: string,
  base: string,
  marcado = true,
  grupo = 0,
  formato?: FormatoCampo,
): Regra => (texto, paragrafo) =>
  todos(re, texto).map((m) => {
    const valor = m[grupo];
    const pos = m.index + m[0].indexOf(valor);
    return {
      id: `${base}:${valor}`,
      tipo,
      formato,
      rotuloTipo,
      valor,
      base,
      variante: { trecho: valor, molde: '{{§}}' },
      paragrafo,
      posicao: pos,
      marcado,
    };
  });

const normal = (t: string) =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');

const REGRAS: Regra[] = [
  // Valor em reais, com ou sem o extenso entre parênteses logo depois.
  (texto, paragrafo) =>
    todos(/R\$\s?(\d{1,3}(?:\.\d{3})*,\d{2})(\s*\(([^)\n]{3,250})\))?/g, texto).map((m) => {
      const num = m[1];
      const ini = m[0].indexOf(num);
      const prefixo = m[0].slice(0, ini);
      const ext = m[3];
      const ehExtenso = !!ext && /rea(l|is)|centavo/i.test(ext);
      let variante: Variante;
      if (ehExtenso) {
        const meio = m[2].slice(0, m[2].indexOf('('));
        const maiusculo = ext.trim().charAt(0) === ext.trim().charAt(0).toUpperCase();
        variante = { trecho: m[0], molde: `${prefixo}{{§}}${meio}({{§_${maiusculo ? 'Extenso' : 'extenso'}}})` };
      } else {
        variante = { trecho: prefixo + num, molde: `${prefixo}{{§}}` };
      }
      return {
        id: `valor:${num}`, tipo: 'moeda', rotuloTipo: 'Valor', valor: `R$ ${num}`, base: 'valor',
        variante, paragrafo, posicao: m.index, marcado: true,
      };
    }),
  // CNPJ aceita letras nas 12 primeiras posições (formato alfanumérico, 07/2026).
  simples(/\b[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}\b/g, 'texto', 'CNPJ', 'cnpj', true, 0, 'cnpj'),
  simples(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, 'texto', 'CPF', 'cpf', true, 0, 'cpf'),
  // RG muda de formato por estado: sem máscara, só texto.
  simples(/\b(\d{1,2}\.\d{3}\.\d{3}(?:-[\dXx])?)(?=\s*SSP)/g, 'texto', 'RG', 'rg', true, 1),
  simples(/\b\d{5}-\d{3}\b/g, 'texto', 'CEP', 'cep', true, 0, 'cep'),
  simples(/[\w.+-]+@[\w-]+\.[\w.]+[a-z]/gi, 'texto', 'E-mail', 'email', true, 0, 'email'),
  // Telefone começa desmarcado: no contrato costuma ser o da própria empresa (rodapé).
  simples(/(?:\(\d{2}\)|\b\d{2})\s?9?\d{4}-\d{4}\b/g, 'texto', 'Telefone', 'telefone', false, 0, 'telefone'),
  simples(/\b\d{2}\/\d{2}\/\d{4}\b/g, 'data', 'Data', 'data'),
  // "01 de novembro de 2023": vira o extenso da data digitada.
  (texto, paragrafo) =>
    todos(new RegExp(`\\b(\\d{1,2}) de (${MESES}) de (\\d{4})\\b`, 'gi'), texto).map((m) => ({
      id: `data_extenso:${m[0].toLowerCase()}`, tipo: 'data' as const, rotuloTipo: 'Data por extenso', valor: m[0],
      base: 'data', variante: { trecho: m[0], molde: '{{§_extenso}}' }, paragrafo, posicao: m.index, marcado: true,
    })),
  // "12 (doze)": só quando o extenso confere com o número, para não pegar
  // qualquer coisa entre parênteses. Começa desmarcado: prazos fixos de
  // cláusula ("02 (dois) dias úteis") aparecem aqui também.
  (texto, paragrafo) =>
    todos(/\b(\d{1,4})\s?\(([A-Za-zÀ-ú][A-Za-zÀ-ú\s,-]{1,80})\)/g, texto)
      .filter((m) => normal(numeroPorExtenso(Number(m[1]))) === normal(m[2]))
      .map((m) => {
        const maiusculo = m[2].charAt(0) === m[2].charAt(0).toUpperCase();
        const meio = m[0].slice(m[1].length, m[0].indexOf('('));
        return {
          id: `numero:${m[1]}`, tipo: 'numero' as const, rotuloTipo: 'Número', valor: `${m[1]} (${m[2]})`,
          base: 'numero', variante: { trecho: m[0], molde: `{{§}}${meio}({{§_${maiusculo ? 'Extenso' : 'extenso'}}})` },
          paragrafo, posicao: m.index, marcado: false,
        };
      }),
];

/** Palavras que vêm antes do valor viram o nome sugerido ("VALOR MENSAL: R$…" → valor_mensal). */
function nomePeloContexto(antes: string, base: string, tipo: Candidato['tipo']): string {
  const palavras = antes
    .replace(/\d[\d./-]*/g, ' ')
    .split(/[^A-Za-zÀ-ú]+/)
    .filter((p) => p.length >= 2)
    .slice(-3);
  let s = slug(palavras.join(' '));
  if (!s || s === base || /^(r|de|do|da|em|no|na)$/.test(s)) return base;
  if (tipo === 'moeda' && !s.startsWith('valor')) s = `valor_${s}`;
  if (tipo === 'data' && !/data|inicio|vencimento/.test(s)) s = `data_${s}`;
  return s.slice(0, 40).replace(/_+$/, '');
}

export function valoresFixos(): Set<string> {
  return new Set(
    (process.env.CONTRATOS_VALORES_FIXOS || '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  );
}

export function detectarCandidatos(paragrafos: string[], fixos: Set<string> = valoresFixos()): Candidato[] {
  const achados: Achado[] = [];
  paragrafos.forEach((texto, i) => {
    for (const regra of REGRAS) achados.push(...regra(texto, i));
  });

  const porId = new Map<string, Achado[]>();
  for (const a of achados) {
    const lista = porId.get(a.id) ?? [];
    lista.push(a);
    porId.set(a.id, lista);
  }

  const usados = new Set<string>();
  const candidatos: Candidato[] = [];
  // ordem de leitura: o primeiro que aparece no contrato vem primeiro na tela
  const grupos = [...porId.values()].sort(
    (a, b) => a[0].paragrafo - b[0].paragrafo || a[0].posicao - b[0].posicao,
  );

  for (const grupo of grupos) {
    const p = grupo[0];
    const texto = paragrafos[p.paragrafo];
    const antes = texto.slice(Math.max(0, p.posicao - 60), p.posicao);
    let nome = nomePeloContexto(antes, p.base, p.tipo);
    let n = 2;
    const raiz = nome;
    while (usados.has(nome)) nome = `${raiz}_${n++}`;
    usados.add(nome);

    const variantes = new Map<string, Variante>();
    for (const a of grupo) variantes.set(a.variante.trecho, a.variante);

    const ini = Math.max(0, p.posicao - 45);
    const fim = Math.min(texto.length, p.posicao + p.variante.trecho.length + 45);
    const fixo = fixos.has(p.valor) || fixos.has(p.valor.replace(/^R\$\s?/, ''));

    candidatos.push({
      id: p.id,
      tipo: p.tipo,
      ...(p.formato ? { formato: p.formato } : {}),
      valor: p.valor,
      rotuloTipo: p.rotuloTipo,
      nomeSugerido: nome,
      ocorrencias: grupo.length,
      contexto: `${ini > 0 ? '…' : ''}${texto.slice(ini, fim)}${fim < texto.length ? '…' : ''}`,
      marcadoPorPadrao: p.marcado && !fixo,
      variantes: [...variantes.values()],
    });
  }
  return candidatos;
}
