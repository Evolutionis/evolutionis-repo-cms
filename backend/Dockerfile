# Backend do CMS no Railway.
#
# Com este arquivo na pasta do serviço, o Railway passa a construir por ele em
# vez de detectar o projeto sozinho. O motivo são duas peças de fora do Node
# usadas pelos contratos (docs/contratos.md):
#   - LibreOffice: gera o PDF dos contratos e conta as páginas do Word convertido
#   - Python + pdf2docx: aceita contrato base em PDF, convertendo para Word
# O resto repete o que o Railway já fazia: npm ci, nest build e `npm start`
# (migrate deploy + seed + node dist/main).

FROM node:20-bookworm-slim

# fonts-liberation2: métricas iguais a Arial/Times/Courier, para o PDF não
# reflowar o contrato com outra fonte. fonts-crosextra-carlito/caladea: o
# mesmo para Calibri/Cambria. openssl: exigido pelo Prisma na imagem slim.
# libglib2.0-0: o OpenCV que o pdf2docx usa pede a glib.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      libreoffice-writer \
      fonts-liberation2 fonts-crosextra-carlito fonts-crosextra-caladea fonts-dejavu-core \
      python3 python3-pip libglib2.0-0 \
      openssl ca-certificates \
 && pip3 install --no-cache-dir --break-system-packages pdf2docx==0.5.13 \
 && apt-get clean \
 && rm -rf /var/lib/apt/lists/* /root/.cache

ENV LIBREOFFICE_BIN=soffice \
    PDF2DOCX_PYTHON=python3

WORKDIR /app

# Dependências antes do código, para o cache do Docker servir quando só o
# código mudar. O postinstall roda `prisma generate`, por isso o schema vem junto.
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
CMD ["npm", "start"]
