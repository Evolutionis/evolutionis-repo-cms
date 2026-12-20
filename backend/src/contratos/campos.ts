/**
 * Campos de um modelo de contrato e como os valores digitados viram o texto
 * que entra no .docx.
 *
 * Regra que o resto do módulo segue: o formulário só pede os campos "de
 * verdade". O que dá para calcular a partir deles (valor por extenso, total
 * de uma lista, nome em maiúsculas) é derivado aqui e nunca é digitado — é
 * justamente o tipo de coisa que, feita à mão, sai errada no contrato.
 */
import extenso from 'extenso';

export type TipoCampo = 'texto' | 'moeda' | 'numero' | 'data' | 'lista';

export interface Campo {
  nome: string;
  rotulo: string;
  tipo: TipoCampo;
  /** Só em `lista`: os campos de cada item (ex.: unidades → nome, cnpj, valor). */
  itens?: Campo[];
}

/** Sufixos que o sistema calcula. Um campo digitado não pode terminar assim. */
export const SUFIXOS_DERIVADOS = ['_extenso', '_Extenso', '_maiusculo'] as const;
/** Chaves que existem dentro de cada item de lista. */
export const CHAVES_DE_ITEM = ['_n', '_primeiro', '_ultimo'] as const;

const NOME_VALIDO = /^[a-z][a-z0-9_]{0,59}$/;

export function nomeValido(nome: string): boolean {
  return NOME_VALIDO.test(nome) && !SUFIXOS_DERIVADOS.some((s) => nome.endsWith(s)) && !nome.includes('_total_');
}

/** "valor_mensal" → "Valor mensal" */
export function rotuloDe(nome: string): string {
  const t = nome.replace(/_/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Palpite de tipo pelo nome, usado quando o Word já chega com marcadores. */
export function tipoPeloNome(nome: string): TipoCampo {
  if (/(^|_)(valor|preco|total|montante|salario)(_|$)/.test(nome)) return 'moeda';
  if (/(^|_)(data|inicio|vencimento|assinatura_data)(_|$)/.test(nome)) return 'data';
  if (/(^|_)(meses|dias|anos|quantidade|qtd|vigencia_meses|prazo_meses)(_|$)/.test(nome)) return 'numero';
  return 'texto';
}

/** Transforma "Limpeza, Asseio e Copa" em "limpeza_asseio_e_copa". */
export function slug(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'n_$1')
    .slice(0, 50);
}

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

export function formatarMoeda(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function moedaPorExtenso(v: number): string {
  return extenso(Number(v.toFixed(2)), { mode: 'currency' }) as string;
}

export function numeroPorExtenso(v: number): string {
  return extenso(v) as string;
}

export function capitalizar(t: string): string {
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

/** Aceita 35122.32, "35122.32", "35.122,32" e "R$ 35.122,32". */
export function lerMoeda(bruto: unknown): number | null {
  if (typeof bruto === 'number') return Number.isFinite(bruto) ? bruto : null;
  if (typeof bruto !== 'string') return null;
  let t = bruto.replace(/R\$\s?/i, '').trim();
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** Aceita "2026-12-20" (input date do navegador) e "20/12/2026". */
export function lerData(bruto: unknown): { dia: number; mes: number; ano: number } | null {
  if (typeof bruto !== 'string') return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bruto.trim());
  if (m) return { ano: +m[1], mes: +m[2], dia: +m[3] };
  m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(bruto.trim());
  if (m) return { dia: +m[1], mes: +m[2], ano: +m[3] };
  return null;
}

function dataValida(d: { dia: number; mes: number; ano: number }) {
  const t = new Date(Date.UTC(d.ano, d.mes - 1, d.dia));
  return t.getUTCFullYear() === d.ano && t.getUTCMonth() === d.mes - 1 && t.getUTCDate() === d.dia;
}

const dois = (n: number) => String(n).padStart(2, '0');

// ---------------------------------------------------------------------------
// Dados digitados → dados do modelo
// ---------------------------------------------------------------------------

export class ErroDeDados extends Error {
  constructor(public problemas: string[]) {
    super(problemas.join(' '));
  }
}

/**
 * Valida o que veio do formulário e devolve o objeto que o docxtemplater usa,
 * já com os derivados. Junta todos os problemas antes de recusar, para o
 * operador corrigir tudo de uma vez.
 */
export function prepararDados(campos: Campo[], dados: Record<string, unknown>): Record<string, unknown> {
  const problemas: string[] = [];
  const saida = preparar(campos, dados ?? {}, problemas, '');
  if (problemas.length) throw new ErroDeDados(problemas);
  return saida;
}

function preparar(
  campos: Campo[],
  dados: Record<string, unknown>,
  problemas: string[],
  onde: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const c of campos) {
    const bruto = dados[c.nome];
    const rotulo = `${onde}${c.rotulo}`;

    if (c.tipo === 'lista') {
      const itens = Array.isArray(bruto) ? bruto : [];
      if (itens.length === 0) {
        problemas.push(`${rotulo}: adicione pelo menos um item.`);
        continue;
      }
      const preparados = itens.map((item, i) => ({
        ...preparar(c.itens ?? [], (item ?? {}) as Record<string, unknown>, problemas, `${rotulo} ${i + 1} → `),
        _n: i + 1,
        _primeiro: i === 0,
        _ultimo: i === itens.length - 1,
      }));
      out[c.nome] = preparados;

      // Totais e listas prontas: o que o contrato costuma repetir no texto
      // corrido ("CNPJ: 11.222.333/0001-81 | 11.222.333/0002-62").
      for (const sub of c.itens ?? []) {
        if (sub.tipo === 'moeda') {
          const soma = itens.reduce((acc: number, it) => acc + (lerMoeda((it as any)?.[sub.nome]) ?? 0), 0);
          const ext = moedaPorExtenso(soma);
          out[`${c.nome}_total_${sub.nome}`] = formatarMoeda(soma);
          out[`${c.nome}_total_${sub.nome}_extenso`] = ext;
          out[`${c.nome}_total_${sub.nome}_Extenso`] = capitalizar(ext);
        }
        if (sub.tipo !== 'lista') {
          out[`${c.nome}_${sub.nome}_juntos`] = preparados.map((p) => p[sub.nome]).join(' | ');
        }
      }
      continue;
    }

    const vazio = bruto === undefined || bruto === null || String(bruto).trim() === '';
    if (vazio) {
      problemas.push(`${rotulo}: preencha este campo.`);
      continue;
    }

    if (c.tipo === 'moeda') {
      const v = lerMoeda(bruto);
      if (v === null || v < 0) {
        problemas.push(`${rotulo}: valor inválido (use 1.234,56).`);
        continue;
      }
      const ext = moedaPorExtenso(v);
      out[c.nome] = formatarMoeda(v);
      out[`${c.nome}_extenso`] = ext;
      out[`${c.nome}_Extenso`] = capitalizar(ext);
    } else if (c.tipo === 'numero') {
      const t = String(bruto).trim();
      if (!/^\d{1,9}$/.test(t)) {
        problemas.push(`${rotulo}: use só números inteiros.`);
        continue;
      }
      const ext = numeroPorExtenso(Number(t));
      out[c.nome] = t; // mantém zeros à esquerda: "02 (dois) dias úteis"
      out[`${c.nome}_extenso`] = ext;
      out[`${c.nome}_Extenso`] = capitalizar(ext);
    } else if (c.tipo === 'data') {
      const d = lerData(bruto);
      if (!d || !dataValida(d)) {
        problemas.push(`${rotulo}: data inválida.`);
        continue;
      }
      out[c.nome] = `${dois(d.dia)}/${dois(d.mes)}/${d.ano}`;
      out[`${c.nome}_extenso`] = `${dois(d.dia)} de ${MESES[d.mes - 1]} de ${d.ano}`;
    } else {
      const t = String(bruto).trim();
      out[c.nome] = t;
      out[`${c.nome}_maiusculo`] = t.toLocaleUpperCase('pt-BR');
    }
  }
  return out;
}

/** Confere a estrutura de campos que chega do front antes de gravar. */
export function validarCampos(campos: unknown, dentroDeLista = false): Campo[] {
  if (!Array.isArray(campos) || campos.length === 0) {
    throw new ErroDeDados(['O modelo precisa de pelo menos um campo.']);
  }
  const vistos = new Set<string>();
  const tipos: TipoCampo[] = ['texto', 'moeda', 'numero', 'data', 'lista'];
  return campos.map((bruto: any) => {
    const nome = String(bruto?.nome ?? '');
    if (!nomeValido(nome)) {
      throw new ErroDeDados([`Nome de campo inválido: "${nome}". Use letras minúsculas, números e _.`]);
    }
    if (vistos.has(nome)) throw new ErroDeDados([`Campo repetido: "${nome}".`]);
    vistos.add(nome);
    const tipo = tipos.includes(bruto?.tipo) ? (bruto.tipo as TipoCampo) : 'texto';
    if (tipo === 'lista' && dentroDeLista) throw new ErroDeDados([`"${nome}": lista dentro de lista não é suportada.`]);
    const campo: Campo = { nome, rotulo: String(bruto?.rotulo || rotuloDe(nome)).slice(0, 80), tipo };
    if (tipo === 'lista') campo.itens = validarCampos(bruto?.itens, true);
    return campo;
  });
}
