import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { Arquivo, ContratosService, CriarModeloBody } from './contratos.service';

/** Content-Disposition com nome em ASCII e em UTF-8, para todo navegador baixar com o nome certo. */
function download(a: Arquivo): StreamableFile {
  return new StreamableFile(a.dados, {
    type: a.tipo,
    length: a.dados.length,
    disposition: `attachment; filename="${a.nome}"; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
  });
}

// Tudo aqui exige login. Criar serviço, modelo e contrato é uso do dia a dia
// (EDITOR incluso); excluir um contrato gerado fica com ADMIN — ver RolesGuard.
@UseGuards(AuthGuard('jwt'))
@Controller('contratos')
export class ContratosController {
  constructor(private contratos: ContratosService) {}

  // --- serviços (as "pastas")

  @Get('servicos')
  listarServicos() {
    return this.contratos.listarServicos();
  }

  @Post('servicos')
  criarServico(@Body() body: { nome: string }) {
    return this.contratos.criarServico(body?.nome);
  }

  // --- modelos em branco

  // Não grava nada: só diz o que achou no arquivo, para a tela montar a escolha.
  @Post('modelos/analisar')
  analisar(@Body() body: { fileName: string; base64: string }) {
    return this.contratos.analisar(body?.fileName, body?.base64);
  }

  @Post('modelos')
  criarModelo(@Body() body: CriarModeloBody, @Req() req: any) {
    return this.contratos.criarModelo(body ?? ({} as CriarModeloBody), req.user.userId);
  }

  @Get('modelos/:id')
  obterModelo(@Param('id', ParseUUIDPipe) id: string) {
    return this.contratos.obterModelo(id);
  }

  // ?qual=original devolve o arquivo como chegou; sem isso, o modelo em branco.
  @Get('modelos/:id/arquivo')
  async arquivoDoModelo(@Param('id', ParseUUIDPipe) id: string, @Query('qual') qual?: string) {
    return download(await this.contratos.arquivoDoModelo(id, qual ?? 'modelo'));
  }

  // --- contratos gerados

  @Get()
  listar(@Query('servicoId') servicoId?: string) {
    return this.contratos.listarContratos(servicoId || undefined);
  }

  @Post()
  gerar(@Body() body: { modeloId: string; titulo: string; dados: Record<string, unknown> }, @Req() req: any) {
    return this.contratos.gerar(body ?? ({} as any), req.user.userId);
  }

  // ?formato=pdf converte na hora (precisa do LibreOffice no servidor); sem isso, Word.
  @Get(':id/arquivo')
  async arquivoDoContrato(@Param('id', ParseUUIDPipe) id: string, @Query('formato') formato?: string) {
    return download(await this.contratos.arquivoDoContrato(id, formato ?? 'docx'));
  }

  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  @Delete(':id')
  excluir(@Param('id', ParseUUIDPipe) id: string) {
    return this.contratos.excluirContrato(id);
  }
}
