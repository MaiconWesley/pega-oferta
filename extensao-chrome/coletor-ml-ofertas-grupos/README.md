# Coletor ML — Ofertas por Grupo v1.1.0

Coleta ofertas do Mercado Livre por categoria dos 3 grupos (Papelaria,
Beleza/Casa/Cozinha, Moda Plusize/Beleza) e envia para o painel
Pega Oferta, que converte o link com a tag ML já cadastrada.

Novidade da v1.1.0 (pedido de 02/01/2027): os produtos pegos pela extensão
também são salvos nas listas CSV dos grupos.

- Horários: **06:40, 10:40, 14:40 e 18:40**, 8 produtos por grupo em cada
  rodada (32 ML/dia/grupo; os outros 32 do dia são Shopee). A coleta
  começa **10 minutos antes** das rodadas Shopee das :50, para os itens ML
  já estarem no painel quando a rotina das :50 mesclar nas listas.
- Para cada produto, a extensão envia:
  1. `POST {servidor}/api/v1/ofertas` — fila do painel, link convertido
     com a sua tag ML.
  2. `POST {servidor}/api/v1/csv-grupos` — linha do produto
     `{grupo, id, title, url, image, price, categoria}`, com
     `id = mercadolivre-<MLB...>` e `tipo = afiliado_mercadolivre` na
     lista. O painel guarda a linha (dedupe por id, link já com a sua
     tag) e a rotina das :50 anexa só as linhas novas no mesmo CSV do
     Drive de cada grupo; papelaria entra também na planilha da vitrine.
- Se o endpoint `csv-grupos` falhar ou responder 404 (ex.: ainda não
  publicado no painel), a linha fica na **fila de pendentes** da extensão
  e é reenviada automaticamente na rodada seguinte. Nada se perde; o
  popup mostra quantos estão pendentes.
- O Chrome precisa estar aberto e logado no Mercado Livre nesses horários.
  Navegador fechado = rodada ML não acontece (a Shopee completa a rodada).
- Se o Mercado Livre pedir verificação/captcha ou login, a extensão para
  e avisa por notificação. Ela não burla bloqueio.
- Nunca clica em Favoritos; não mexe em listas do ML. Sem foto, o produto
  não entra.

## Instalar / atualizar

1. Descompacte o zip numa pasta fixa.
2. Abra `chrome://extensions`, ligue o **Modo do desenvolvedor**.
3. **Carregar sem compactação** e escolha a pasta descompactada.
   (Atualizar: substitua os arquivos da pasta e clique em recarregar.
   A chave e o histórico salvos são mantidos.)
4. Clique no ícone da extensão, confira o servidor
   (`https://ofertas.mwms.com.br`), cole a chave da API do painel
   (painel → Conexões → Chaves, nível "Mexer na fila") e **Salvar**.
5. Teste de 1 coleta: botão **Coletar agora (teste)** e confira no painel
   se os produtos entraram na fila com a sua tag. Depois da próxima
   rodada das :50, confira se as linhas ML entraram nos CSVs do Drive.

O botão **Exportar CSV** baixa **1 arquivo por grupo**, com nome e header
exatos da lista correspondente: `produtos-achadinhos.csv` (papelaria,
13 colunas), `produtos-beleza-casa-cozinha.csv` e
`produtos-moda-plusize.csv` (16 colunas).

## v1.1.1 — coleta central, publicação por painel

A coleta dos 3 grupos acontece só pelo painel ofertas. Como cada painel
publica só o grupo dele (ofertas = Beleza/Casa/Cozinha, neli = Moda
Plusize, vivi = Papelaria), a extensão só manda direto para a fila do
ofertas os itens de Beleza/Casa/Cozinha. Papelaria e Moda Plusize vão
apenas para a lista CSV do grupo e chegam aos painéis deles pela fonte
CSV configurada em cada um.
