/**
 * PDF → Word, para quem só tem o contrato em PDF à mão.
 *
 * A conversão (pdf2docx, em Python) mantém o texto, mas pode bagunçar a
 * formatação: no contrato da Hunter Douglas, 9 páginas viraram 13 e a tabela
 * do Quadro 01 foi parar em outra página. Por isso ela nunca é aceita às
 * cegas. Junto com o Word convertido vão duas conferências que a tela mostra:
 *
 *   - texto: cada linha do PDF tem de estar no Word (ignorando espaços, que
 *     são o que a extração de PDF mais erra). Passou do limite, o modelo não
 *     é criado a partir dele.
 *   - páginas: quantas o PDF tem e quantas o Word convertido dá. Diferença é
 *     sinal de formatação mexida — a tela pede para conferir antes de seguir.
 */
import { execFile } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { docxParaPdf } from './pdf';

export class ConversaoIndisponivel extends Error {}

/** Acima disto de texto faltando, o Word convertido não serve de modelo. */
export const LIMITE_TEXTO_FALTANDO = 0.02;

const PYTHON = () => process.env.PDF2DOCX_PYTHON || 'python3';
const LIMITE_MS = 120_000;
const MARCA = '@@RESULTADO@@';

// Converte e, no mesmo passo, lê o texto e as páginas do PDF com o PyMuPDF
// (que já vem com o pdf2docx). O log do pdf2docx vai para o stderr; o
// resultado sai numa linha marcada para não se misturar com nada.
const SCRIPT = `
import sys, json, logging
logging.disable(logging.CRITICAL)
import fitz
from pdf2docx import Converter
entrada, saida = sys.argv[1], sys.argv[2]
doc = fitz.open(entrada)
paginas = doc.page_count
texto = "\\n".join(p.get_text() for p in doc)
doc.close()
cv = Converter(entrada)
cv.convert(saida)
cv.close()
print("${MARCA}" + json.dumps({"paginas": paginas, "texto": texto}))
`;

export interface ConferenciaTexto {
  /** fração das letras/números do PDF que não estão no Word (0 a 1) */
  faltando: number;
  /** até 10 linhas do PDF que não apareceram no Word */
  linhasFaltando: string[];
}

export interface Conversao {
  docx: Buffer;
  paginasPdf: number;
  /** null quando não há LibreOffice no servidor para contar */
  paginasWord: number | null;
  texto: ConferenciaTexto;
}

const normal = (t: string) =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Confere se o texto do PDF está no Word. Compara sem espaços nem pontuação:
 * "execuçãode" (PDF) e "execução de" (Word) contam como iguais, porque esse é
 * o erro mais comum da extração e não muda o contrato.
 */
export function conferirTexto(textoPdf: string, paragrafosWord: string[]): ConferenciaTexto {
  const word = normal(paragrafosWord.join(''));
  let total = 0;
  let perdido = 0;
  const linhasFaltando: string[] = [];
  for (const linha of textoPdf.split('\n')) {
    const n = normal(linha);
    if (n.length < 4) continue; // número de página, letra solta
    total += n.length;
    if (!word.includes(n)) {
      perdido += n.length;
      if (linhasFaltando.length < 10) linhasFaltando.push(linha.trim());
    }
  }
  return { faltando: total ? perdido / total : 0, linhasFaltando };
}

/** Conta páginas de um PDF sem biblioteca: cada página tem um "/Type /Page". */
export function contarPaginas(pdf: Buffer): number {
  return (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
}

export async function pdfParaDocx(
  pdf: Buffer,
  paragrafosDoDocx: (docx: Buffer) => string[],
): Promise<Conversao> {
  const pasta = await mkdtemp(join(tmpdir(), 'pdf2docx-'));
  try {
    const entrada = join(pasta, 'contrato.pdf');
    const saida = join(pasta, 'contrato.docx');
    await writeFile(entrada, pdf);

    const stdout = await new Promise<string>((ok, falha) => {
      execFile(PYTHON(), ['-c', SCRIPT, entrada, saida], { timeout: LIMITE_MS, maxBuffer: 20 * 1024 * 1024 }, (erro: any, out, err) => {
        if (erro?.code === 'ENOENT' || /ModuleNotFoundError|No module named/.test(String(err))) {
          falha(new ConversaoIndisponivel('A conversão de PDF para Word não está instalada neste servidor. Envie o contrato em Word (.docx).'));
        } else if (erro) {
          falha(new ConversaoIndisponivel('Não consegui converter este PDF para Word. Se ele for digitalizado (imagem), não há texto para converter; envie o Word.'));
        } else ok(out);
      });
    });

    const linha = stdout.split('\n').reverse().find((l) => l.startsWith(MARCA));
    if (!linha) throw new ConversaoIndisponivel('Não consegui converter este PDF para Word. Envie o contrato em Word (.docx).');
    const { paginas, texto } = JSON.parse(linha.slice(MARCA.length)) as { paginas: number; texto: string };
    if (normal(texto).length < 50) {
      throw new ConversaoIndisponivel('Este PDF não tem texto (parece digitalizado). Envie o contrato em Word (.docx).');
    }

    const docx = await readFile(saida);
    let paginasWord: number | null = null;
    try {
      paginasWord = contarPaginas(await docxParaPdf(docx));
    } catch {
      paginasWord = null; // sem LibreOffice: a tela avisa que não deu para comparar
    }

    return { docx, paginasPdf: paginas, paginasWord, texto: conferirTexto(texto, paragrafosDoDocx(docx)) };
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}
