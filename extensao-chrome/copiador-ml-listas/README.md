# Copiador de Listas — Mercado Livre (Chrome, v1.6.0)

Escuta uma ou mais listas do Mercado Livre e copia os produtos novos para a sua lista, sem duplicar. Checagem automática de hora em hora (configurável), rodando logado no seu Chrome — não guarda senha nem usa API externa (o Mercado Livre não tem API pública de listas; a cópia é feita pela interface do produto, como você faria clicando).

Pré-preenchido:
- **Fonte:** lista do Promobit que você mandou.
- **Destino:** sua lista **Melina e Biel** (`c26ab01c-a56e-4f17-87a4-d4eb7b9f475d`), nome já pré-preenchido.

## Instalar
1. Descompacte o zip numa pasta fixa (não apague depois).
2. Chrome → `chrome://extensions` → ative **Modo do desenvolvedor**.
3. **Carregar sem compactação** → escolha a pasta descompactada.
4. Fixe o ícone na barra. Esteja **logado no Mercado Livre** no mesmo Chrome.

## Primeiro uso (teste de 1 item)
1. Abra a extensão e confira fonte/destino.
2. Confira **Nome exato da lista**: já vem **Melina e Biel**. A extensão reconhece a linha mesmo se ela vier com contador (ex.: “Melina e Biel · 12 produtos”) e só marca copiado depois que o diálogo confirma/fecha.
3. Clique **Testar copiar 1** (abre aba visível). Confira na sua lista se o produto entrou.
4. Deu certo → deixe **Escutar de hora em hora** ligado. A rodada cheia copia até o **Máx. por rodada** (padrão 20) e o resto fica para a próxima hora.

## Como funciona cada rodada
1. Abre sua lista destino e lê o que já está nela (não duplica).
2. Abre cada fonte ativa, rola a página para carregar tudo e lê os produtos.
3. Para cada produto novo: abre a página, clica em **Adicionar a uma lista** (se a opção só aparecer depois do coração/favorito, ela clica no coração e depois na opção), escolhe a lista configurada e confirma. Favoritar sozinho não conta como copiado. Pausa de alguns segundos entre itens.
   - **Favoritos nunca é desmarcado:** se o produto já está favoritado, ela não clica no coração (clicar desmarcaria); só usa o hover para achar a opção. No diálogo, se **Favoritos** estava marcado e desmarcar ao escolher a lista destino, ela remarca antes de confirmar.
4. Registra tudo no popup (encontrados / já tinha / copiados / parciais / erros) e avisa por notificação quando copia algo.

## Várias fontes
Popup → **Listas fonte** → **+ Adicionar fonte** (nome + URL da lista). Desmarque a caixinha para pausar uma fonte sem apagar.

## Travas de segurança
- **v1.6.0 — não adiciona só aos favoritos:** versões anteriores podiam confirmar o diálogo só com **Meus favoritos** marcado se o clique na linha da lista não pegava, gravando como copiado. Agora marca a lista destino, **confere que ela ficou marcada** antes de confirmar (linha e, se preciso, caixinha direto); se não marcar, não confirma nada e registra as opções/marcadas. Favoritos não é mais lista reserva. Ao atualizar, registros "copiado" antigos são limpos para conferência nova (a lista destino relida evita duplicar).
- **v1.5.0 — lista não encontrada usa a que existir:** o nome correto conferido na tela é **Melina e Biel**. Se ela não aparecer no diálogo (ou vier com descrição, ex.: “Melina e Biel lista de afiliados, privada”), a extensão não para mais com erro: escolhe a lista existente no diálogo (primeira lista própria; desde a v1.6.0, Favoritos nunca conta) e registra no popup qual lista foi usada.
- Se cair em **login, captcha ou bloqueio**, a rodada pausa, a aba fica aberta para você resolver e nada é forçado. Depois é só **Rodar agora**.
- **v1.4.0 — não desmarca Favoritos:** produto já favoritado não recebe clique no coração (isso desfavoritava); coração de card de recomendação é ignorado; no diálogo, Favoritos marcado é preservado/remarcado ao escolher **Melina e Biel**.
- **v1.3.0 — captcha falso corrigido:** o ML carrega iframe de reCAPTCHA invisível em página normal; agora só pausa se o desafio estiver **visível na tela** (ou título/URL de verificação). Página mostrando produtos/botões nunca pausa por esse sinal.
- Produto que só favorita sem abrir escolha de lista fica marcado **parcial** no registro (não conta como copiado) — confira manualmente.
- **Parar** interrompe a rodada; **Limpar histórico** esquece os copiados (a lista destino é relida e continua protegendo contra duplicar).

## Limites honestos
- Precisa do Chrome aberto e logado; com o Chrome fechado, a checagem da hora não roda (roda na próxima abertura pelo alarme).
- Se o Mercado Livre mudar a tela do diálogo de listas, o clique pode falhar — o **Diagnosticar** mostra no registro quais botões a extensão está vendo, para ajustar.
- Não testada ao vivo na sua conta: o teste de 1 item é a prova. Se falhar, mande o registro do popup.
