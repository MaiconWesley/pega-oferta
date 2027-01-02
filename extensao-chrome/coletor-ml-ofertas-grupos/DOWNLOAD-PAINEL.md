# Entrada na página /download do painel (pedido dele em 02/01/2027 00:33)

Adicionar o Coletor ML — Ofertas por Grupo v1.1.0 à lista de downloads
do painel Pega Oferta (página /download atrás do login, nos 3 painéis),
no mesmo padrão das outras extensões (zip em downloads/*.b64 servido por
/api/download/[arquivo] atrás do login).

- Arquivo: ~/workspace/extensao-ml-ofertas-grupos-v1.1.0.zip
- Nome exibido: Coletor ML — Ofertas por Grupo
- Versão: 1.1.0
- Descrição curta: Coleta ofertas do Mercado Livre dos 3 grupos
  (Papelaria, Beleza/Casa/Cozinha, Moda Plusize/Beleza) às
  06:40/10:40/14:40/18:40, envia para a fila do painel com a sua tag
  e salva as linhas nas listas CSV dos grupos. Chrome aberto e logado
  no Mercado Livre nesses horários; nunca clica em Favoritos.
- Instalação: descompactar, chrome://extensions, Modo do desenvolvedor,
  Carregar sem compactação, colar a chave da API do painel no ícone da
  extensão e testar com "Coletar agora (teste)".

Fazer junto com o endpoint /api/v1/csv-grupos (ENDPOINT-CSV-GRUPOS.md),
no mesmo commit/deploy, após a confirmação exata dele:
"pode processar o repositório pega-oferta mesmo com o risco".
Verificar /download 200 nos 3 painéis e o arquivo atrás do login (401 sem login).
