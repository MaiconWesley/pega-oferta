# Vitrine Ofertas → Lista Mercado Livre (Chrome, v1.4.0)

Pega **todos os produtos do Mercado Livre da vitrine do site de ofertas** (`https://ofertas.mwms.com.br/vitrine`) e adiciona à sua lista **Minhas Recomendações** no Mercado Livre, sem duplicar. Checagem automática de hora em hora (configurável), rodando logado no seu Chrome — não guarda senha nem usa API externa.

É uma extensão **separada** da “Copiador de Listas ML” (que copia de listas fonte, ex.: Promobit). Esta aqui a fonte é a vitrine. Destino: **Minhas Recomendações** — não Favoritos e não outra lista. Caminho principal (v1.4.0, descoberto por ele): abrindo o produto pelo link direto da vitrine, abaixo da caixa **“Comprar agora” / “Adicionar ao carrinho”** tem o botão direto **“Adicionar a Minhas Recomendações”** — a extensão clica nele (rola a página um pouco se ele só aparecer mais para baixo) e confere que o botão mudou para adicionado/remover ou que apareceu o aviso do ML; sem confirmação, não grava como adicionado. Se esse botão não aparecer, só tenta “Adicionar a uma lista” já visível/hover (marcar **Minhas Recomendações**, **desmarcar “Meus favoritos”** e confirmar) — **nunca clica no coração**, para não adicionar aos favoritos. Se **Minhas Recomendações** não aparecer no diálogo, **não confirma nada** e o registro mostra as opções vistas.

## Instalar
1. Descompacte o zip numa pasta fixa (não apague depois).
2. Chrome → `chrome://extensions` → ative **Modo do desenvolvedor**.
3. **Carregar sem compactação** → escolha a pasta descompactada.
4. Fixe o ícone na barra. Esteja **logado no Mercado Livre** no mesmo Chrome.

## Primeiro uso (teste de 1 item)
1. Abra a extensão e confira vitrine/destino (já vêm preenchidos).
2. Clique **Diagnosticar vitrine** — ela abre a vitrine, filtra Mercado Livre e o registro mostra quantos produtos do ML achou (não adiciona nada).
3. Clique **Testar adicionar 1** (aba visível). Confira na lista **Minhas Recomendações** se o produto entrou (e se não ficou só nos Favoritos).
4. Deu certo → **Rodar agora** adiciona o resto (até o **Máx. por rodada**, padrão 50) e deixe **Checar de hora em hora** ligado para os produtos novos da vitrine entrarem sozinhos.

## Como funciona cada rodada
1. Abre a vitrine, clica no filtro **Mercado Livre** e em **Ver mais ofertas** até carregar todos (a vitrine guarda as últimas 120 ofertas enviadas; só os do ML entram, Shopee/Amazon/etc. ficam fora, e produto marcado **“Acabou”** é pulado).
2. Abre sua lista destino e lê o que já está nela (não duplica), além do histórico da própria extensão.
3. Para cada produto novo: abre pelo link da vitrine (`/ir/<id>`, que redireciona até o produto no ML) e clica no botão direto **Adicionar a Minhas Recomendações**, abaixo da caixa de compra, conferindo a mudança do botão/aviso. Se o botão direto não aparecer: **Adicionar a uma lista** → marca **Minhas Recomendações**, desmarca **Meus favoritos** e confirma. Favoritar sozinho não conta como adicionado. Pausa de alguns segundos entre itens.
4. Registra tudo no popup (ML na vitrine / já tinha / adicionados / parciais / erros) e avisa por notificação quando adiciona algo.

## Travas de segurança
- **Sem duplicar:** produto já na lista destino ou já feito em rodada anterior é pulado. Parcial/erro tenta de novo na rodada seguinte.
- Se cair em **login, captcha ou bloqueio** de verdade, a rodada pausa, a aba fica aberta para você resolver e nada é forçado. Depois é só **Rodar agora**.
- **v1.4.0 — botão pela classe exata, nunca Favoritos:** o botão real do ML é um `div.ui-vpp-gift-registry-wishlist-new-experience--mobile` com `span.__label` "Adicionar a **MinhasRecomendações**" (não é `<button>`/`<a>` — a v1.3.0 não achava e caía no coração). Agora esse seletor é o principal, o clique vai no span e só grava com confirmação (botão vira "Adicionado a…" ou aviso do ML). Se o botão não aparecer, a extensão **não clica no coração** — para sem adicionar aos favoritos.
- **Botão direto primeiro (v1.3.0):** “Adicionar a Minhas Recomendações” abaixo de “Comprar agora”/“Adicionar ao carrinho” é o caminho principal — sem diálogo e sem passar pelos Favoritos. Já adicionado, o botão mostra adicionado/remover e o produto é pulado. No caminho antigo, **“Meus favoritos” é desmarcado** antes de confirmar.
- **v1.2.0 — destino é “Minhas Recomendações”:** as versões anteriores miravam **Melina e Biel** (nome errado para a URL destino) e o produto acabava nos Favoritos/outra lista. Agora o nome padrão e a configuração salva com o nome antigo são corrigidos sozinhos para **Minhas Recomendações**; a linha do diálogo é reconhecida pelo nome (mesmo com “Predeterminada”/contador) ou pelo ID da lista na URL; **“Meus favoritos” é desmarcado** antes de confirmar; e **não há mais lista reserva** — se **Minhas Recomendações** não aparecer no diálogo, nada é confirmado e o registro mostra as opções vistas. Ao atualizar, os registros "copiado" antigos são limpos para os produtos serem conferidos de novo contra **Minhas Recomendações** (quem já está nela de verdade continua pulado, sem duplicar).
- **v1.1.0 — não adiciona só aos favoritos:** marca a lista destino, confere na tela que ela ficou marcada (linha e, se preciso, caixinha direto) e só então clica em Confirmar; se não marcar, não confirma nada.
- **Parar** interrompe a rodada; **Limpar histórico** esquece os feitos (a lista destino é relida e continua protegendo contra duplicar).

## Limites honestos
- Precisa do Chrome aberto e logado; com o Chrome fechado, a checagem da hora não roda (roda na próxima abertura pelo alarme).
- A vitrine mostra as **últimas 120 ofertas enviadas** — produto do ML que já saiu da vitrine não é alcançado por esta extensão.
- Abrir o produto pelo link da vitrine conta como clique na oferta (`/ir/<id>`), igual a clicar no card.
- Não testada ao vivo na sua conta: o **Diagnosticar vitrine** + **Testar adicionar 1** são a prova. Se falhar, mande o registro do popup.
