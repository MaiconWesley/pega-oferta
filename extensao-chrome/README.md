# Extensao Chrome — pega-oferta (1 clique)

Capture qualquer oferta direto da pagina da Amazon, Mercado Livre, Shopee, AliExpress ou Magalu sem copiar link nem trocar tag manualmente.

## Como instalar em 30 segundos
1. Abra `chrome://extensions` (ou `edge://extensions` / `brave://extensions`).
2. Ligue o **Modo do desenvolvedor** no canto superior direito.
3. Clique em **Carregar sem compactacao** e selecione esta pasta (`extensao-chrome`).
4. No painel, va em **Conexoes → Chaves**, crie uma chave nivel **Mexer na fila** (para **Disparar agora**, nivel **Enviar**) e copie o token (`po_live_...`).
5. Abra qualquer produto em uma loja, clique no icone da extensao, cole o token no campo **Token de API** (fica salvo) e escolha **Enviar pro comeco da fila** (entra na frente de todas as filas, com a sua tag) ou **Disparar agora**.

O servidor padrao ja e `https://ofertas.mwms.com.br`. Outro painel? Troque o **Servidor** para `https://seu-dominio` e aceite o pedido de permissao do Chrome (a extensao so pede acesso a esse endereco).