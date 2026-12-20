/**
 * Leitura e troca de texto dentro de um .docx sem perder a formatação.
 *
 * O Word quebra uma mesma frase em vários pedaços (<w:t>) por motivos que não
 * aparecem na tela: revisão ortográfica, histórico de edição, um negrito que
 * começou e terminou. "48.775.191/0001-90" pode estar em três pedaços. Por
 * isso a busca é feita no texto do PARÁGRAFO inteiro e a troca é devolvida
 * aos pedaços: o texto novo fica no primeiro pedaço tocado (herdando a
 * formatação dele) e os seguintes perdem só a parte que foi trocada.
 */
import PizZip from 'pizzip';

/** Partes do .docx que têm texto de contrato. */
const PARTES_DE_TEXTO = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

export class DocxInvalido extends Error {}

export function abrirDocx(arquivo: Buffer): PizZip {
  let zip: PizZip;
  try {
    zip = new PizZip(arquivo);
  } catch {
    throw new DocxInvalido('O arquivo não é um .docx válido.');
  }
  if (!zip.file('word/document.xml')) throw new DocxInvalido('O arquivo não é um .docx válido.');
  return zip;
}

export function partesDeTexto(zip: PizZip): string[] {
  const nomes = Object.keys(zip.files).filter((n) => PARTES_DE_TEXTO.test(n));
  // document.xml primeiro: é a ordem em que o texto aparece para quem lê.
  return nomes.sort((a, b) => (a === 'word/document.xml' ? -1 : b === 'word/document.xml' ? 1 : a.localeCompare(b)));
}

// ---------------------------------------------------------------------------
// Entidades XML
// ---------------------------------------------------------------------------

export function decodificar(t: string): string {
  return t
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function codificar(t: string): string {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ---------------------------------------------------------------------------
// Parágrafos
// ---------------------------------------------------------------------------

interface Pedaco {
  /** posição do conteúdo do <w:t> no XML (entre a tag de abertura e a de fechamento) */
  ini: number;
  fim: number;
  /** posição da tag de abertura, para poder pôr xml:space="preserve" */
  abreIni: number;
  abreFim: number;
  texto: string;
  mudou: boolean;
}

interface Paragrafo {
  pedacos: Pedaco[];
}

/**
 * Agrupa os <w:t> por parágrafo. Usa uma pilha porque caixa de texto do Word
 * põe parágrafos DENTRO de parágrafos — um regex "<w:p>…</w:p>" juntaria tudo.
 */
function paragrafos(xml: string): Paragrafo[] {
  const token = /<w:p(?=[\s>/])[^>]*?(\/?)>|<\/w:p>|(<w:t(?:\s[^>]*)?>)([\s\S]*?)<\/w:t>/g;
  const pilha: Paragrafo[] = [];
  const prontos: Paragrafo[] = [];
  let m: RegExpExecArray | null;
  while ((m = token.exec(xml))) {
    const s = m[0];
    if (s.startsWith('</w:p>')) {
      const p = pilha.pop();
      if (p) prontos.push(p);
    } else if (s.startsWith('<w:p')) {
      if (m[1] !== '/') pilha.push({ pedacos: [] }); // <w:p/> vazio não tem texto
    } else {
      const atual = pilha[pilha.length - 1];
      if (!atual) continue;
      const abre = m[2];
      atual.pedacos.push({
        abreIni: m.index,
        abreFim: m.index + abre.length,
        ini: m.index + abre.length,
        fim: m.index + abre.length + m[3].length,
        texto: decodificar(m[3]),
        mudou: false,
      });
    }
  }
  while (pilha.length) prontos.push(pilha.pop()!);
  return prontos;
}

/** Texto de cada parágrafo do documento, na ordem de leitura. */
export function textoDosParagrafos(zip: PizZip): string[] {
  const out: string[] = [];
  for (const parte of partesDeTexto(zip)) {
    const xml = zip.file(parte)!.asText();
    for (const p of paragrafos(xml)) {
      const t = p.pedacos.map((x) => x.texto).join('');
      if (t.trim()) out.push(t);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Troca
// ---------------------------------------------------------------------------

export interface Troca {
  /** Chave usada para contar as ocorrências (normalmente o nome do campo). */
  chave: string;
  /** Texto exato a procurar. */
  trecho: string;
  /** Texto que entra no lugar. Recebe o trecho achado (útil para variar por caixa). */
  por: (achado: string) => string;
  /** Busca sem diferenciar maiúsculas/minúsculas. */
  ignorarCaixa?: boolean;
}

function escaparRegex(t: string) {
  return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Aplica as trocas no .docx inteiro (corpo, cabeçalhos e rodapés) e devolve
 * quantas vezes cada chave foi encontrada. Trechos mais longos vão primeiro:
 * "48.775.191/0001-90 | 48.775.191/0002-70" não pode ser comido pela troca do
 * primeiro CNPJ sozinho.
 */
export function aplicarTrocas(zip: PizZip, trocas: Troca[]): Record<string, number> {
  const contagem: Record<string, number> = {};
  for (const t of trocas) contagem[t.chave] = contagem[t.chave] ?? 0;
  const ordem = [...trocas].filter((t) => t.trecho.length > 0).sort((a, b) => b.trecho.length - a.trecho.length);

  for (const parte of partesDeTexto(zip)) {
    const xml = zip.file(parte)!.asText();
    const ps = paragrafos(xml);
    let mexeu = false;

    for (const p of ps) {
      if (!p.pedacos.length) continue;
      for (const troca of ordem) {
        const re = new RegExp(escaparRegex(troca.trecho), troca.ignorarCaixa ? 'giu' : 'gu');
        let de = 0;
        for (;;) {
          const cheio = p.pedacos.map((x) => x.texto).join('');
          re.lastIndex = de;
          const m = re.exec(cheio);
          if (!m) break;
          const novo = troca.por(m[0]);
          substituir(p, m.index, m.index + m[0].length, novo);
          contagem[troca.chave]++;
          mexeu = true;
          de = m.index + novo.length;
        }
      }
    }

    if (mexeu) zip.file(parte, remontar(xml, ps));
  }
  return contagem;
}

/** Troca o intervalo [ini, fim) do texto do parágrafo, mexendo só nos pedaços tocados. */
function substituir(p: Paragrafo, ini: number, fim: number, novo: string) {
  let pos = 0;
  let primeiro = -1;
  for (let i = 0; i < p.pedacos.length; i++) {
    const x = p.pedacos[i];
    const a = pos;
    const b = pos + x.texto.length;
    pos = b;
    if (b <= ini || a >= fim) continue;
    const corteIni = Math.max(ini - a, 0);
    const corteFim = Math.min(fim - a, x.texto.length);
    if (primeiro === -1) {
      primeiro = i;
      x.texto = x.texto.slice(0, corteIni) + novo + x.texto.slice(corteFim);
    } else {
      x.texto = x.texto.slice(0, corteIni) + x.texto.slice(corteFim);
    }
    x.mudou = true;
  }
}

/** Reescreve o XML com os textos novos, do fim para o começo para não deslocar posições. */
function remontar(xml: string, ps: Paragrafo[]): string {
  const todos = ps.flatMap((p) => p.pedacos).filter((x) => x.mudou).sort((a, b) => b.ini - a.ini);
  let out = xml;
  for (const x of todos) {
    let abre = out.slice(x.abreIni, x.abreFim);
    // sem isto o Word some com os espaços das pontas ("R$ " vira "R$")
    if (!/xml:space=/.test(abre)) abre = abre.replace(/^<w:t/, '<w:t xml:space="preserve"');
    out = out.slice(0, x.abreIni) + abre + codificar(x.texto) + out.slice(x.fim);
  }
  return out;
}

export function gerarBuffer(zip: PizZip): Buffer {
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
}
