/**
 * .docx → PDF com o LibreOffice instalado no servidor.
 *
 * Cada conversão usa uma pasta temporária e um perfil próprio do LibreOffice:
 * duas conversões ao mesmo tempo com o mesmo perfil travam uma à outra.
 */
import { execFile } from 'child_process';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { pathToFileURL } from 'url';

export class PdfIndisponivel extends Error {}

const BINARIO = () => process.env.LIBREOFFICE_BIN || 'soffice';
const LIMITE_MS = 60_000;

export async function docxParaPdf(docx: Buffer): Promise<Buffer> {
  const pasta = await mkdtemp(join(tmpdir(), 'contrato-'));
  try {
    const entrada = join(pasta, 'contrato.docx');
    await writeFile(entrada, docx);
    await new Promise<void>((ok, falha) => {
      execFile(
        BINARIO(),
        [
          `-env:UserInstallation=${pathToFileURL(join(pasta, 'perfil')).href}`,
          '--headless',
          '--convert-to',
          'pdf',
          '--outdir',
          pasta,
          entrada,
        ],
        { timeout: LIMITE_MS },
        (erro: any) => {
          if (erro?.code === 'ENOENT') {
            falha(new PdfIndisponivel('O LibreOffice não está instalado neste servidor. Baixe o contrato em Word.'));
          } else if (erro) {
            falha(new PdfIndisponivel('Não consegui converter o contrato para PDF. Baixe em Word.'));
          } else ok();
        },
      );
    });
    return await readFile(join(pasta, 'contrato.pdf')).catch(() => {
      throw new PdfIndisponivel('Não consegui converter o contrato para PDF. Baixe em Word.');
    });
  } finally {
    await rm(pasta, { recursive: true, force: true });
  }
}
