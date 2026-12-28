# Pega Oferta em várias instâncias (Docker)

Cada instância é um Pega Oferta completo e isolado: **porta própria, volume
próprio (banco SQLite, sessões de WhatsApp/Telegram, segredo interno) e
arquivo de ambiente próprio**. Uma não enxerga os dados da outra.

| Instância | Porta local | Volume | Env |
|---|---|---|---|
| instancia1 | 127.0.0.1:3001 | dados-instancia1 | .env.instancia1 |
| instancia2 | 127.0.0.1:3002 | dados-instancia2 | .env.instancia2 |
| instancia3 | 127.0.0.1:3003 | dados-instancia3 | .env.instancia3 |

## Subir

```bash
cp .env.instancia.example .env.instancia1   # opcional, um por instância
docker compose -f docker-compose.multi.yml up -d --build
docker compose -f docker-compose.multi.yml ps
```

Portas e URLs públicas podem ser trocadas sem editar o compose:
`PEGA1_PORTA`, `PEGA2_PORTA`, `PEGA3_PORTA`, `PEGA1_URL`, `PEGA2_URL`,
`PEGA3_URL` (no ambiente ou num `.env` ao lado do compose).

## Mais instâncias

Copie um bloco `instanciaN`, troque nome, `container_name`, porta, volume e
`env_file`, e declare o volume novo no fim do arquivo.

## Cuidados

- As portas ficam em `127.0.0.1`: para publicar, coloque um proxy HTTPS
  (Caddy/Nginx) na frente de cada uma, com um domínio por instância, e
  ajuste `PEGA*_URL` para o domínio público.
- Não compartilhe volume nem `.env.instancia*` entre instâncias: banco e
  sessão do WhatsApp são por instância.
- Backup de uma instância = backup do volume dela
  (`docker run --rm -v pega-oferta_dados-instancia1:/dados -v "$PWD":/bkp alpine tar czf /bkp/instancia1.tgz -C /dados .`).
- Atualizar todas: `docker compose -f docker-compose.multi.yml up -d --build`
  (os volumes são preservados).
