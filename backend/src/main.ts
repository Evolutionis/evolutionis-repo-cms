import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { PROXIES_CONFIAVEIS } from './throttler.config';

// Dureza defensiva, não fechamento de vulnerabilidade: sem estas variáveis
// o comportamento do processo seria indefinido em vários pontos (JWT
// assinado com segredo ausente, GitHubService sem token, Prisma sem string
// de conexão). Falha cedo e com mensagem clara em vez de subir quebrado.
// Nota: testado durante a auditoria de segurança que o jsonwebtoken já
// recusa segredo vazio/indefinido e lança exceção (não gera token
// forjável) — isto aqui é só para não deixar o processo tentar subir sem
// sentido.
function validarVariaveisObrigatorias() {
  const faltando: string[] = [];

  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    faltando.push('JWT_SECRET (ausente ou com menos de 32 caracteres)');
  }
  if (!process.env.GITHUB_TOKEN) {
    faltando.push('GITHUB_TOKEN');
  }
  if (!process.env.DATABASE_URL) {
    faltando.push('DATABASE_URL');
  }

  if (faltando.length > 0) {
    throw new Error(
      `Variáveis de ambiente obrigatórias ausentes ou inválidas: ${faltando.join(', ')}. ` +
      'Configure-as antes de iniciar o backend.',
    );
  }
}

async function bootstrap() {
  validarVariaveisObrigatorias();

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Uploads chegam em base64 dentro do JSON (imagens do site e contratos .docx).
  // O padrão do Express é 100 KB, pouco para um contrato; 15 MB cobre os 10 MB
  // que o módulo de contratos aceita, já com o acréscimo do base64.
  app.useBodyParser('json', { limit: '15mb' });

  // O rate limit identifica o cliente por req.ip. Sem isto, o Express devolve
  // o endereço do peer TCP — atrás do proxy do Railway, o mesmo para todo
  // mundo — e o limite "por IP" vira um balde único: um atacante queima as 5
  // tentativas do minuto e o administrador legítimo leva 429 sem ter tentado.
  // Há um teste em test/throttle-login.test.ts que demonstra esse efeito.
  app.set('trust proxy', PROXIES_CONFIAVEIS);

  // CORS: libera o front do admin. Em produção, troque '*' pela URL do admin.
  app.enableCors({
    origin: process.env.ADMIN_ORIGIN || true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    // Sem isto o navegador esconde o nome do arquivo nos downloads de contrato.
    exposedHeaders: ['Content-Disposition'],
    credentials: true,
  });

  // Railway injeta a porta via process.env.PORT
  const port = process.env.PORT || 3000;
  await app.listen(port, '0.0.0.0');
  console.log(`Backend rodando na porta ${port}`);
}
bootstrap();
