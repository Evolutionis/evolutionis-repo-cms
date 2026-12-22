import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { Campo, ErroDeDados, FORMATOS, FormatoCampo, TipoCampo, validarCampos } from './campos';
import { CampoManual, Selecao, analisar, camposDosMarcadores, criarModeloEmBranco, preencher } from './modelo';
import { PdfIndisponivel, docxParaPdf } from './pdf';
import { ConversaoIndisponivel, LIMITE_TEXTO_FALTANDO, pdfParaDocx } from './conversao';
import { DocxInvalido, abrirDocx, textoDosParagrafos } from './docx';

/** Contrato de 10 MB já é muito; acima disso é quase certo que veio o arquivo errado. */
export const TAMANHO_MAXIMO = 10 * 1024 * 1024;

export interface Arquivo {
  dados: Buffer;
  nome: string;
  tipo: string;
}

export interface CriarModeloBody {
  servicoId?: string;
  novoServico?: string;
  /** Sempre um .docx: o enviado ou o convertido de PDF na análise. */
  fileName: string;
  base64: string;
  /** Quando o contrato veio em PDF: o PDF, guardado como original. */
  original?: { fileName: string; base64: string };
  /** Modo "bruto": valores detectados que viram campo. */
  selecoes?: Selecao[];
  /** Modo "bruto": textos digitados pelo operador (nome do cliente etc.). */
  manuais?: CampoManual[];
  /** Modo "marcado": tipo e rótulo ajustados na tela, por nome. */
  campos?: Campo[];
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Converte os erros do motor (que não sabem de HTTP) em respostas da API. */
function http<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ErroDeDados) throw new BadRequestException(e.problemas.join(' '));
    if (e instanceof DocxInvalido) throw new BadRequestException(e.message);
    throw e;
  }
}

function lerArquivo(fileName: string, base64: string, aceita: RegExp = /\.docx$/i): Buffer {
  if (!fileName || !base64) throw new BadRequestException('Envie o arquivo do contrato.');
  if (!aceita.test(fileName)) {
    throw new BadRequestException(
      /\.pdf$/i.test(fileName)
        ? 'Este PDF precisa passar pela conversão para Word antes. Envie de novo na tela de adicionar contrato base.'
        : 'O arquivo precisa ser Word (.docx) ou PDF.',
    );
  }
  if (base64.length > Math.ceil((TAMANHO_MAXIMO * 4) / 3) + 4) {
    throw new PayloadTooLargeException('O arquivo passa de 10 MB.');
  }
  return Buffer.from(base64, 'base64');
}

const ehPdf = (nome: string) => /\.pdf$/i.test(nome);

/** Nome de arquivo seguro para o download (sem barra, aspas ou acento quebrado). */
export function nomeDeArquivo(base: string, extensao: string): string {
  const limpo = base
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return `${limpo || 'contrato'}.${extensao}`;
}

@Injectable()
export class ContratosService {
  constructor(private prisma: PrismaService) {}

  // ------------------------------------------------------------- serviços

  async listarServicos() {
    const servicos = await this.prisma.servico.findMany({
      orderBy: { nome: 'asc' },
      select: {
        id: true,
        nome: true,
        createdAt: true,
        _count: { select: { contratos: true } },
        modelos: {
          where: { ativo: true },
          take: 1,
          select: { id: true, versao: true, campos: true, nomeOriginal: true, createdAt: true },
        },
      },
    });
    return servicos.map((s) => {
      const m = s.modelos[0];
      return {
        id: s.id,
        nome: s.nome,
        createdAt: s.createdAt,
        totalContratos: s._count.contratos,
        modelo: m
          ? {
              id: m.id,
              versao: m.versao,
              totalCampos: (m.campos as unknown as Campo[]).length,
              nomeOriginal: m.nomeOriginal,
              createdAt: m.createdAt,
            }
          : null,
      };
    });
  }

  async criarServico(nomeBruto: string) {
    const nome = (nomeBruto ?? '').trim().replace(/\s+/g, ' ');
    if (nome.length < 2 || nome.length > 80) {
      throw new BadRequestException('O nome do serviço precisa ter entre 2 e 80 caracteres.');
    }
    try {
      return await this.prisma.servico.create({ data: { nome }, select: { id: true, nome: true } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException(`Já existe um serviço chamado "${nome}".`);
      }
      throw e;
    }
  }

  // -------------------------------------------------------------- modelos

  /**
   * Lê o contrato e devolve campos (Word já marcado) ou valores sugeridos
   * (contrato preenchido). PDF é convertido para Word antes, e a resposta
   * leva o Word convertido e a conferência da conversão: é esse Word que a
   * tela manda de volta para criar o modelo.
   */
  async analisar(fileName: string, base64: string) {
    const arquivo = lerArquivo(fileName, base64, /\.(docx|pdf)$/i);
    if (!ehPdf(fileName)) return http(() => analisar(arquivo));

    let conv;
    try {
      conv = await pdfParaDocx(arquivo, (docx) => textoDosParagrafos(abrirDocx(docx)));
    } catch (e) {
      if (e instanceof ConversaoIndisponivel) throw new BadRequestException(e.message);
      throw e;
    }
    const analise = http(() => analisar(conv.docx));
    return {
      ...analise,
      conversao: {
        fileName: fileName.replace(/\.pdf$/i, '.docx'),
        base64: conv.docx.toString('base64'),
        paginasPdf: conv.paginasPdf,
        paginasWord: conv.paginasWord,
        textoFaltando: conv.texto.faltando,
        linhasFaltando: conv.texto.linhasFaltando,
        limiteTextoFaltando: LIMITE_TEXTO_FALTANDO,
      },
    };
  }

  async criarModelo(body: CriarModeloBody, authorId: string) {
    const docx = lerArquivo(body.fileName, body.base64);
    // Veio de PDF: o modelo sai do Word convertido e o PDF fica como original.
    const original = body.original ? lerArquivo(body.original.fileName, body.original.base64, /\.pdf$/i) : docx;
    const nomeOriginal = (body.original?.fileName ?? body.fileName).slice(0, 200);

    const criado = http(() => {
      const analise = analisar(docx);
      if (analise.modo === 'marcado') {
        return { arquivo: docx, campos: this.ajustarTipos(camposDosMarcadores(docx), body.campos), ocorrencias: {} };
      }
      return criarModeloEmBranco(docx, body.selecoes ?? [], body.manuais ?? []);
    });

    const modelo = await this.prisma.$transaction(async (tx) => {
      const servicoId = await this.resolverServico(tx, body);
      const ultimo = await tx.modeloContrato.findFirst({
        where: { servicoId },
        orderBy: { versao: 'desc' },
        select: { versao: true },
      });
      await tx.modeloContrato.updateMany({ where: { servicoId, ativo: true }, data: { ativo: false } });
      return tx.modeloContrato.create({
        data: {
          servicoId,
          versao: (ultimo?.versao ?? 0) + 1,
          campos: criado.campos as unknown as Prisma.InputJsonValue,
          arquivoModelo: criado.arquivo,
          arquivoOriginal: original,
          nomeOriginal,
          authorId,
        },
        select: { id: true, servicoId: true, versao: true, campos: true },
      });
    });
    return { ...modelo, ocorrencias: criado.ocorrencias };
  }

  /** No Word já marcado os nomes vêm do arquivo; da tela só aceitamos tipo e rótulo. */
  private ajustarTipos(base: Campo[], vindos?: Campo[]): Campo[] {
    if (!vindos?.length) return base;
    const tipos: TipoCampo[] = ['texto', 'moeda', 'numero', 'data'];
    const porNome = new Map(vindos.map((c) => [c.nome, c]));
    const ajusta = (lista: Campo[], fonte: Map<string, Campo>): Campo[] =>
      lista.map((c) => {
        const v = fonte.get(c.nome);
        if (!v) return c;
        const novo: Campo = { ...c, rotulo: String(v.rotulo || c.rotulo).slice(0, 80) };
        if (c.tipo === 'lista') {
          novo.itens = ajusta(c.itens ?? [], new Map((v.itens ?? []).map((i) => [i.nome, i])));
        } else if (tipos.includes(v.tipo)) {
          novo.tipo = v.tipo;
          // formato vem junto do tipo; "" ou ausente = texto livre
          if (v.tipo === 'texto' && FORMATOS.includes(v.formato as FormatoCampo)) novo.formato = v.formato;
          else delete novo.formato;
        }
        return novo;
      });
    return http(() => validarCampos(ajusta(base, porNome)));
  }

  private async resolverServico(tx: Prisma.TransactionClient, body: CriarModeloBody): Promise<string> {
    if (body.servicoId) {
      const s = await tx.servico.findUnique({ where: { id: body.servicoId }, select: { id: true } });
      if (!s) throw new NotFoundException('Serviço não encontrado.');
      return s.id;
    }
    const nome = (body.novoServico ?? '').trim().replace(/\s+/g, ' ');
    if (nome.length < 2 || nome.length > 80) {
      throw new BadRequestException('Escolha um serviço ou digite o nome de um novo (2 a 80 caracteres).');
    }
    const existente = await tx.servico.findUnique({ where: { nome }, select: { id: true } });
    if (existente) throw new ConflictException(`Já existe um serviço chamado "${nome}". Escolha-o na lista.`);
    const s = await tx.servico.create({ data: { nome }, select: { id: true } });
    return s.id;
  }

  async obterModelo(id: string) {
    const m = await this.prisma.modeloContrato.findUnique({
      where: { id },
      select: {
        id: true,
        versao: true,
        ativo: true,
        campos: true,
        nomeOriginal: true,
        createdAt: true,
        servico: { select: { id: true, nome: true } },
      },
    });
    if (!m) throw new NotFoundException('Modelo não encontrado.');
    return m;
  }

  async arquivoDoModelo(id: string, qual: string): Promise<Arquivo> {
    const m = await this.prisma.modeloContrato.findUnique({
      where: { id },
      select: { versao: true, arquivoModelo: qual !== 'original', arquivoOriginal: qual === 'original', nomeOriginal: true, servico: { select: { nome: true } } },
    });
    if (!m) throw new NotFoundException('Modelo não encontrado.');
    if (qual === 'original') {
      const pdf = ehPdf(m.nomeOriginal);
      return {
        dados: Buffer.from(m.arquivoOriginal!),
        nome: nomeDeArquivo(m.nomeOriginal.replace(/\.(docx|pdf)$/i, ''), pdf ? 'pdf' : 'docx'),
        tipo: pdf ? 'application/pdf' : DOCX,
      };
    }
    return {
      dados: Buffer.from(m.arquivoModelo!),
      nome: nomeDeArquivo(`Modelo em branco - ${m.servico.nome} - v${m.versao}`, 'docx'),
      tipo: DOCX,
    };
  }

  // ------------------------------------------------------------ contratos

  listarContratos(servicoId?: string) {
    return this.prisma.contrato.findMany({
      where: servicoId ? { servicoId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        titulo: true,
        createdAt: true,
        servico: { select: { id: true, nome: true } },
        modelo: { select: { versao: true } },
        author: { select: { username: true } },
      },
    });
  }

  async gerar(body: { modeloId: string; titulo: string; dados: Record<string, unknown> }, authorId: string) {
    const titulo = (body.titulo ?? '').trim().replace(/\s+/g, ' ');
    if (titulo.length < 2 || titulo.length > 120) {
      throw new BadRequestException('Dê um nome ao contrato (2 a 120 caracteres) para achá-lo depois na lista.');
    }
    const modelo = await this.prisma.modeloContrato.findUnique({
      where: { id: body.modeloId },
      select: { id: true, servicoId: true, campos: true, arquivoModelo: true },
    });
    if (!modelo) throw new NotFoundException('Modelo não encontrado.');

    const arquivo = http(() =>
      preencher(Buffer.from(modelo.arquivoModelo), modelo.campos as unknown as Campo[], body.dados ?? {}),
    );

    return this.prisma.contrato.create({
      data: {
        servicoId: modelo.servicoId,
        modeloId: modelo.id,
        titulo,
        dados: (body.dados ?? {}) as Prisma.InputJsonValue,
        arquivo,
        authorId,
      },
      select: { id: true, titulo: true, createdAt: true },
    });
  }

  async arquivoDoContrato(id: string, formato: string): Promise<Arquivo> {
    const c = await this.prisma.contrato.findUnique({ where: { id }, select: { titulo: true, arquivo: true } });
    if (!c) throw new NotFoundException('Contrato não encontrado.');
    const docx = Buffer.from(c.arquivo);
    if (formato !== 'pdf') return { dados: docx, nome: nomeDeArquivo(c.titulo, 'docx'), tipo: DOCX };
    try {
      return { dados: await docxParaPdf(docx), nome: nomeDeArquivo(c.titulo, 'pdf'), tipo: 'application/pdf' };
    } catch (e) {
      if (e instanceof PdfIndisponivel) throw new ServiceUnavailableException(e.message);
      throw e;
    }
  }

  async excluirContrato(id: string) {
    const r = await this.prisma.contrato.deleteMany({ where: { id } });
    if (r.count === 0) throw new NotFoundException('Contrato não encontrado.');
    return { ok: true };
  }
}
