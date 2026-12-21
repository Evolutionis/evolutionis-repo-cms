/**
 * O ciclo de um modelo: analisar o .docx que chegou, transformá-lo em modelo
 * em branco e, depois, preencher o modelo com os dados de um cliente.
 *
 * Dois jeitos de um .docx virar modelo:
 *   - "bruto": um contrato já preenchido (o caso comum). O operador marca os
 *     valores que mudam e eles são trocados por {{marcadores}}.
 *   - "marcado": o Word já chega com {{marcadores}}, inclusive listas
 *     ({{#unidades}}…{{/unidades}}). Os campos saem dos próprios marcadores.
 *     É o caminho para contratos com número variável de itens.
 */
import Docxtemplater from 'docxtemplater';
import PizZip from 'pizzip';
import {
  Campo, FORMATOS, FormatoCampo, SUFIXOS_DERIVADOS, CHAVES_DE_ITEM, ErroDeDados,
  formatoPeloNome, formatoPeloValor, nomeValido, prepararDados, rotuloDe, tipoPeloNome,
} from './campos';
import { Candidato, detectarCandidatos } from './deteccao';
import { Troca, abrirDocx, aplicarTrocas, gerarBuffer, textoDosParagrafos } from './docx';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const InspectModule = require('docxtemplater/js/inspect-module.js');

const OPCOES = {
  delimiters: { start: '{{', end: '}}' },
  paragraphLoop: true,
  linebreaks: true,
  // Campo que sumiu do formulário não pode virar "undefined" no contrato.
  nullGetter: () => '',
  // O erro já vira mensagem para a tela (erroDeModelo); sem isto o
  // docxtemplater também despeja o JSON inteiro no log do servidor.
  errorLogging: false,
};

export type Analise =
  | { modo: 'marcado'; campos: Campo[]; paragrafos: string[] }
  | { modo: 'bruto'; candidatos: Candidato[]; paragrafos: string[] };

/** Mensagem legível a partir do erro do docxtemplater (marcador aberto sem fechar etc.). */
function erroDeModelo(e: any): ErroDeDados {
  const erros: any[] = e?.properties?.errors ?? [e];
  const msgs = erros.slice(0, 5).map((x) => {
    const tag = x?.properties?.xtag ? ` em "${x.properties.xtag}"` : '';
    return `${x?.properties?.explanation || x?.message || 'erro no modelo'}${tag}.`;
  });
  return new ErroDeDados(['O Word tem marcadores com problema:', ...msgs]);
}

function compilar(zip: PizZip, modules: unknown[] = []): Docxtemplater {
  try {
    return new Docxtemplater(zip, { ...OPCOES, modules } as any);
  } catch (e) {
    throw erroDeModelo(e);
  }
}

// ---------------------------------------------------------------------------
// Analisar
// ---------------------------------------------------------------------------

export function analisar(arquivo: Buffer): Analise {
  const paragrafos = textoDosParagrafos(abrirDocx(arquivo));
  // Qualquer "{{" já conta: um marcador mal fechado tem de dar erro legível,
  // não virar "contrato preenchido" e sumir na hora de gerar.
  const temMarcador = paragrafos.some((p) => p.includes('{{'));
  if (temMarcador) return { modo: 'marcado', campos: camposDosMarcadores(arquivo), paragrafos };
  return { modo: 'bruto', candidatos: detectarCandidatos(paragrafos), paragrafos };
}

function ehDerivado(nome: string): string | null {
  for (const s of SUFIXOS_DERIVADOS) if (nome.endsWith(s)) return nome.slice(0, -s.length);
  return null;
}

/** Lê os marcadores do Word e monta a lista de campos que o formulário pede. */
export function camposDosMarcadores(arquivo: Buffer): Campo[] {
  const inspect = new InspectModule();
  compilar(abrirDocx(arquivo), [inspect]);
  const tags: Record<string, Record<string, unknown>> = inspect.getAllTags();
  return montarCampos(tags, false);
}

function montarCampos(tags: Record<string, any>, dentroDeLista: boolean): Campo[] {
  const nomes = Object.keys(tags);
  const listas = nomes.filter((n) => tags[n] && Object.keys(tags[n]).length > 0);
  const campos = new Map<string, Campo>();

  const garantir = (nome: string, tipo: Campo['tipo']) => {
    if (!nomeValido(nome)) {
      throw new ErroDeDados([`Marcador com nome inválido: "{{${nome}}}". Use letras minúsculas, números e _.`]);
    }
    const atual = campos.get(nome);
    if (!atual) campos.set(nome, { nome, rotulo: rotuloDe(nome), tipo });
    else if (atual.tipo === 'texto' && tipo !== 'texto') atual.tipo = tipo;
  };

  for (const nome of nomes) {
    if (dentroDeLista && (CHAVES_DE_ITEM as readonly string[]).includes(nome)) continue;
    if (listas.includes(nome)) {
      if (dentroDeLista) throw new ErroDeDados([`"${nome}": lista dentro de lista não é suportada.`]);
      campos.set(nome, { nome, rotulo: rotuloDe(nome), tipo: 'lista', itens: montarCampos(tags[nome], true) });
      continue;
    }
    // Totais e listas prontas de uma lista: calculados, não pedidos.
    const lista = listas.find((l) => nome.startsWith(`${l}_total_`) || (nome.startsWith(`${l}_`) && nome.endsWith('_juntos')));
    if (!dentroDeLista && lista) continue;

    const base = ehDerivado(nome);
    if (base) {
      // {{valor_extenso}} sem {{valor}} ainda precisa que o valor seja digitado
      const porNome = tipoPeloNome(base);
      const tipo = nome.endsWith('_maiusculo') ? 'texto' : porNome === 'texto' ? 'numero' : porNome;
      garantir(base, tipo);
      continue;
    }
    garantir(nome, tipoPeloNome(nome));
  }
  // {{cnpj}}, {{cpf_representante}}, {{telefone}}: máscara e validação pelo nome.
  for (const c of campos.values()) {
    const f = c.tipo === 'texto' ? formatoPeloNome(c.nome) : undefined;
    if (f) c.formato = f;
  }
  return [...campos.values()];
}

// ---------------------------------------------------------------------------
// Criar o modelo em branco
// ---------------------------------------------------------------------------

export interface Selecao {
  id: string;
  nome: string;
}

export interface CampoManual {
  /** Texto exato como aparece no contrato (ex.: "Hunter Douglas do Brasil"). */
  texto: string;
  nome: string;
  /** Escolhido na tela; sem ele, deduzido pelo texto e pelo nome. "" = texto livre. */
  formato?: FormatoCampo | '';
}

export interface ModeloCriado {
  arquivo: Buffer;
  campos: Campo[];
  ocorrencias: Record<string, number>;
}

/**
 * Troca os valores escolhidos por {{marcadores}}. O arquivo de entrada não é
 * alterado: o resultado é um buffer novo.
 */
export function criarModeloEmBranco(arquivo: Buffer, selecoes: Selecao[], manuais: CampoManual[]): ModeloCriado {
  const zip = abrirDocx(arquivo);
  const paragrafos = textoDosParagrafos(zip);
  const candidatos = new Map(detectarCandidatos(paragrafos).map((c) => [c.id, c]));

  const campos = new Map<string, Campo>();
  const problemas: string[] = [];
  const registrar = (nome: string, tipo: Campo['tipo'], formato?: FormatoCampo) => {
    if (!nomeValido(nome)) {
      problemas.push(`Nome inválido: "${nome}". Use letras minúsculas, números e _ (sem terminar em _extenso ou _maiusculo).`);
      return false;
    }
    const atual = campos.get(nome);
    if (atual && (atual.tipo !== tipo || atual.formato !== formato)) {
      const de = (t: string, f?: string) => (f ? f.toUpperCase() : t);
      problemas.push(`"${nome}" foi usado para ${de(atual.tipo, atual.formato)} e para ${de(tipo, formato)}. Dê nomes diferentes.`);
      return false;
    }
    campos.set(nome, { nome, rotulo: rotuloDe(nome), tipo, ...(formato ? { formato } : {}) });
    return true;
  };

  const trocas: Troca[] = [];
  for (const s of selecoes) {
    const c = candidatos.get(s.id);
    if (!c) {
      problemas.push(`Valor "${s.id}" não foi encontrado no arquivo.`);
      continue;
    }
    if (!registrar(s.nome, c.tipo, c.formato)) continue;
    for (const v of c.variantes) {
      trocas.push({ chave: s.nome, trecho: v.trecho, por: () => v.molde.replace(/§/g, s.nome) });
    }
  }

  for (const m of manuais) {
    const texto = (m.texto ?? '').trim();
    if (texto.length < 3) {
      problemas.push(`"${texto}": o texto do campo precisa ter pelo menos 3 caracteres.`);
      continue;
    }
    const formato =
      m.formato === '' ? undefined
        : m.formato && FORMATOS.includes(m.formato) ? m.formato
          : formatoPeloValor(texto) ?? formatoPeloNome(m.nome);
    if (!registrar(m.nome, 'texto', formato)) continue;
    // Mesmo texto em caixa alta (título do contrato) vira {{nome_maiusculo}}.
    trocas.push({
      chave: m.nome,
      trecho: texto,
      ignorarCaixa: true,
      por: (achado) =>
        achado !== texto && /\p{L}/u.test(achado) && achado === achado.toLocaleUpperCase('pt-BR')
          ? `{{${m.nome}_maiusculo}}`
          : `{{${m.nome}}}`,
    });
  }

  if (campos.size === 0 && problemas.length === 0) problemas.push('Escolha pelo menos um campo.');
  if (problemas.length) throw new ErroDeDados(problemas);

  // Antes de trocar: quais textos existem no contrato. Um campo que existia e
  // terminou com zero trocas foi engolido por um trecho maior selecionado
  // (o CEP dentro do endereço inteiro) — sai da lista de campos, sem erro.
  const texto = paragrafos.join('\n');
  const textoMinusculo = texto.toLocaleLowerCase('pt-BR');
  const existia = new Set(
    trocas
      .filter((t) => (t.ignorarCaixa ? textoMinusculo.includes(t.trecho.toLocaleLowerCase('pt-BR')) : texto.includes(t.trecho)))
      .map((t) => t.chave),
  );

  const ocorrencias = aplicarTrocas(zip, trocas);
  const zerados = Object.entries(ocorrencias).filter(([, n]) => n === 0).map(([k]) => k);
  const sumidos = zerados.filter((k) => !existia.has(k));
  if (sumidos.length) {
    throw new ErroDeDados([`Não achei no contrato o texto de: ${sumidos.join(', ')}. Confira se está escrito igual ao arquivo.`]);
  }
  for (const k of zerados) {
    campos.delete(k);
    delete ocorrencias[k];
  }
  if (campos.size === 0) throw new ErroDeDados(['Nenhum campo sobrou depois de marcar o contrato.']);

  const arquivoModelo = gerarBuffer(zip);
  compilar(abrirDocx(arquivoModelo)); // garante que o docxtemplater aceita o resultado
  return { arquivo: arquivoModelo, campos: [...campos.values()], ocorrencias };
}

// ---------------------------------------------------------------------------
// Preencher
// ---------------------------------------------------------------------------

export function preencher(modelo: Buffer, campos: Campo[], dados: Record<string, unknown>): Buffer {
  const valores = prepararDados(campos, dados);
  const doc = compilar(abrirDocx(modelo));
  try {
    doc.render(valores);
  } catch (e) {
    throw erroDeModelo(e);
  }
  return doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
}
