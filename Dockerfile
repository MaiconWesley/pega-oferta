FROM node:22-slim AS base
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund

# Servico do WhatsApp (Baileys): sem ele o painel fica sem WhatsApp no container.
# Instala antes do COPY . . (o .dockerignore barra node_modules do contexto, entao nao apaga).
COPY servicos/whatsapp/package.json servicos/whatsapp/package-lock.json* ./servicos/whatsapp/
RUN cd servicos/whatsapp && npm install --no-audit --no-fund --fetch-retries=5

COPY . .
RUN npm run build

EXPOSE 3000
ENV NODE_ENV=production
# Dentro do container o painel escuta em todas as interfaces (o proxy/Traefik chega nele);
# o servico do WhatsApp continua so em 127.0.0.1:4320, dentro do container.
# A sessao do WhatsApp mora em PEGA_DADOS_DIR/whatsapp (volume persistente), nao na imagem.
ENV PEGA_HOST=0.0.0.0
ENV PEGA_DADOS_DIR=/app/dados
# scripts/tudo.mjs sobe painel + WhatsApp juntos e religa quem cair.
CMD ["node", "scripts/tudo.mjs"]
