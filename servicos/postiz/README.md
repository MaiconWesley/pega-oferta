# Postiz local (dentro do Pega Oferta)

Gerenciador de redes sociais **open source (AGPL-3.0)** rodando na sua própria máquina:
o substituto local do Buffer, sem limite de canais/posts do software (valem só os
limites das próprias redes sociais e o `API_LIMIT` de criação via API, aqui em 1000/h).

## Instalar e subir

Pré-requisito: **Docker Desktop** (`winget install -e --id Docker.DockerDesktop`, uma vez).

Depois, dois cliques em **`instalar.bat`** nesta pasta — ele sobe os containers e abre
<http://localhost:4007>. Na primeira vez baixa as imagens (pode demorar) e pode levar
alguns minutos até o painel responder (banco + Temporal subindo).

- Criar conta: na primeira tela do Postiz em `localhost:4007`.
- Parar: `docker compose down` nesta pasta. Logs: `docker compose logs -f postiz`.
- Dados: ficam em `./dados/` desta pasta (bancos, uploads, tokens cifrados). **Não compartilhe essa pasta** — ela contém as sessões das suas redes.

## Conectar as redes

1. Preencha no `.env` deste diretório o ID/secret do app OAuth de cada rede que for ligar
   (vazio = rede desligada). As credenciais se criam no portal de desenvolvedor de cada rede.
2. Reinicie (`instalar.bat` de novo ou `docker compose up -d`).
3. Em `http://localhost:4007`, conecte as contas em **Integrations/Channels**.

Atenção ao callback OAuth: X/LinkedIn/TikTok/Pinterest aceitam retorno em
`http://localhost:4007/...`. Já **Meta (Instagram/Facebook/Threads) exige HTTPS público**
no retorno — para essas, o Postiz precisa estar atrás de um domínio/túnel HTTPS
(não é limitação desta instalação, é regra do Meta).

## Ligar no Pega Oferta (após a integração do provedor)

- Endpoint: `http://127.0.0.1:4007`
- Chave: a API key gerada nas configurações do seu Postiz local.
- No `.env` da raiz do Pega Oferta: `PEGA_PERMITIR_ENDPOINT_LOCAL=1`
  (o painel só chama endpoint local com essa flag, por segurança).

## Arquivos

- `docker-compose.yml` — adaptado do compose oficial do postiz-app: só `127.0.0.1`,
  sem portas de banco/Redis publicadas, Temporal embutido para agendamento.
- `.env` — segredos desta instalação (JWT, senha do banco, chave de criptografia dos
  tokens das redes). Perder a `ENCRYPTION_KEY` = reconectar todas as redes.
- `dynamicconfig/` — configuração do Temporal exigida pelo compose oficial.
