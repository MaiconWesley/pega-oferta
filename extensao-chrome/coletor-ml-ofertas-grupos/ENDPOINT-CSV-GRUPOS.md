# Endpoint csv-grupos do painel — contrato pronto para implementar

Status em 02/01/2027: **não publicado ainda**. A implementação no fork
`MaiconWesley/pega-oferta` parou na checagem de risco de repositório, que
exige a confirmação explícita do usuário: "pode processar o repositório
pega-oferta mesmo com o risco". A extensão v1.1.0 e as 4 rotinas das :50 já
estão prontas para usar o endpoint; enquanto ele não existe, a extensão
guarda as linhas na fila de pendentes e reenvia a cada rodada, e as rotinas
seguem só com Shopee e registram o fato para o resumo das 18:50.

## POST /api/v1/csv-grupos (autenticado)

- Mesma chave da API do painel, nível "Mexer na fila" (Bearer), igual ao
  `POST /api/v1/ofertas`.
- Corpo JSON enviado pela extensão:
  `{grupo, id, title, url, image, price, categoria}`
  - `grupo`: `papelaria` | `beleza-casa-cozinha` | `moda-plusize-beleza`
  - `id`: `mercadolivre-<MLB...>` (ex.: `mercadolivre-MLB1234567890`)
  - `price`: texto como coletado (ex.: `"123,45"`), pode vir vazio
- Servidor: guarda em tabela própria no banco do painel, dedupe por `id`
  (repetido responde 409, que a extensão trata como já guardado).
- O servidor aplica a conversão de tag ML existente (`src/lib/afiliado.ts`
  ou equivalente atual) para o link gravado ser o de afiliado dele.
- Sem foto (`image` vazio) não grava: responde 422.

## GET /api/v1/csv-grupos?grupo=<id> (público)

- Sem autenticação: os dados já são públicos de vitrine, sem segredo.
- Devolve `text/csv` no formato exato de colunas daquele grupo:
  - papelaria (`produtos-achadinhos.csv`, 13 colunas):
    `id,title,description,link,image_link,additional_image_link,price,availability,brand,product_type,condition,tipo,keywords`
  - beleza-casa-cozinha e moda-plusize-beleza (16 colunas): as 13 acima
    mais `categoria_principal,data_adicionado,hora_adicionado`
- Linha ML: `tipo=afiliado_mercadolivre`, `availability=in stock`,
  `condition=new`, `product_type=Achadinhos > <categoria>`,
  `price=<valor com ponto> BRL` quando houver preço, `link` já convertido
  com a tag dele, ordem cronológica de coleta.
- Grupo inválido: 400. Sem linhas: só o header.

## Deploy

Publicar nos 3 painéis (ofertas/vivi/neli) como nas features anteriores e
verificar: raiz 200 nos três, `GET /api/v1/csv-grupos?grupo=papelaria`
respondendo CSV com header, `POST` sem chave respondendo 401.
