-- Ferramenta de contratos: serviços (as "pastas"), modelos em branco e
-- contratos gerados. Os .docx ficam em colunas bytea — ver o comentário no
-- schema.prisma.

CREATE TABLE "Servico" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Servico_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ModeloContrato" (
    "id" TEXT NOT NULL,
    "servicoId" TEXT NOT NULL,
    "versao" INTEGER NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "campos" JSONB NOT NULL,
    "arquivoModelo" BYTEA NOT NULL,
    "arquivoOriginal" BYTEA NOT NULL,
    "nomeOriginal" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "authorId" TEXT,

    CONSTRAINT "ModeloContrato_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Contrato" (
    "id" TEXT NOT NULL,
    "servicoId" TEXT NOT NULL,
    "modeloId" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "dados" JSONB NOT NULL,
    "arquivo" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "authorId" TEXT,

    CONSTRAINT "Contrato_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Servico_nome_key" ON "Servico"("nome");
CREATE UNIQUE INDEX "ModeloContrato_servicoId_versao_key" ON "ModeloContrato"("servicoId", "versao");
CREATE INDEX "Contrato_createdAt_idx" ON "Contrato"("createdAt");
CREATE INDEX "Contrato_servicoId_idx" ON "Contrato"("servicoId");

ALTER TABLE "ModeloContrato" ADD CONSTRAINT "ModeloContrato_servicoId_fkey" FOREIGN KEY ("servicoId") REFERENCES "Servico"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModeloContrato" ADD CONSTRAINT "ModeloContrato_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Contrato" ADD CONSTRAINT "Contrato_servicoId_fkey" FOREIGN KEY ("servicoId") REFERENCES "Servico"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Contrato" ADD CONSTRAINT "Contrato_modeloId_fkey" FOREIGN KEY ("modeloId") REFERENCES "ModeloContrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Contrato" ADD CONSTRAINT "Contrato_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
