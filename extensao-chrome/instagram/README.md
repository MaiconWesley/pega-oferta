# Extensão: Publicador Automático Instagram

Publica posts automaticamente a
partir da fila no Google Drive (`fila-publicacao.json`), em horários
aleatórios.

## Como funciona
1. Verifica a fila em intervalos aleatórios (padrão 90–180 min, só das
   4h às 23h).
2. Baixa a mídia no serviço de fundo (evita bloqueio CORS do Drive),
   abre o Instagram logado e segue o fluxo: **Postar** → selecionar
   imagem/vídeo do computador → **Avançar** → **Avançar** → descrição
   (título + descrição + "🔗 Link na bio para garantir o seu!" +
   hashtags + link) → ativar o **rótulo de IA** → **Compartilhar**.
3. **Padrão seguro para Instagram: 1 por rodada, máx. 5 por dia**
   (configurável no popup, teto rígido de 20/dia no código), pausa
   aleatória de 120–300s entre posts.
4. Marca publicado no armazenamento local (não duplica) e para a
   rodada na hora se o Instagram mostrar aviso/limite.

## Link de afiliado
Link na legenda do Instagram **não é clicável**. A legenda leva o link
no texto + chamada "link na bio" — mantenha o link de afiliado (ou
página de links) na bio do perfil.

## Instalar no Chrome
1. Baixe e descompacte o zip.
2. Abra `chrome://extensions`, ligue o **Modo do desenvolvedor**.
3. **Carregar sem compactação** e selecione a pasta.
4. Faça login no Instagram no mesmo Chrome.
5. Clique no ícone, confira o ID da fila (já vem preenchido) e use
   **Publicar pendentes agora** para testar **1 item primeiro**,
   conferindo o post no perfil antes de ligar o Automático.

## Avisos
- Automação pode gerar limitação/bloqueio da conta; mantenha o padrão
  seguro (5/dia) e aumente aos poucos só sem avisos.
- Se a tela de criação mudar, os seletores em `content.js` podem
  precisar de ajuste — a extensão mostra erro claro em vez de publicar
  errado.
- Só roda com o Chrome aberto e logado no Instagram.

## Versão 1.0.1
- Título limitado a no máximo 100 caracteres: truncamento seguro antes de
  montar a legenda/publicar (corta na última palavra inteira, sem cortar no
  meio, espaços normalizados), aplicado no serviço de fundo e na legenda.

## Versão 1.0.2
- Botão **Pausar/Retomar automação** no popup, com estado visível
  (🟢 rodando / ⏸ pausada / ⚪ automático desligado).
- A pausa persiste no armazenamento local (sobrevive a fechar/reabrir o
  Chrome e a salvar a configuração), cancela a próxima verificação e
  impede novas rodadas — inclusive pelo botão "Publicar pendentes agora".
- Se pausar no meio de uma rodada, o item em andamento termina e é
  marcado como publicado (não duplica) e a rodada para entre itens,
  sem esperar a pausa aleatória inteira.
- **Retomar** volta ao automático se ele estava ligado, reagendando a
  próxima verificação em horário aleatório; se estava desligado, só
  retira a pausa.


## Versão 1.0.3
- Correção: a extensão abria uma rota inexistente no Instagram; agora abre https://www.instagram.com/ (home logada) e aciona Criar/Nova publicação pelos seletores PT/EN.

## Versão 1.0.4
- Correção do erro "botão Criar/Nova publicação não encontrado": no
  Instagram o botão é **Postar**. Ele agora é o primeiro seletor
  (postar, publicar, post, share, depois nova publicação/criar),
  com correspondência exata antes de parcial em texto, aria-label
  e title.
- Fluxo seguinte auditado: menu Publicação/Post só com match exato
  (não clica de novo no Postar), selecionar do computador, avançar/
  continuar, legenda e botão final Compartilhar/Postar/Publicar.

## Versão 1.0.5
- Fluxo completo conforme o Instagram: **Postar** → selecionar
  imagem/vídeo no computador → **Avançar** → **Avançar** (duas etapas,
  com espera e erro claro por etapa) → descrição → **rótulo de IA**
  ativado (procura o interruptor PT/EN, inclusive atrás de
  "Configurações avançadas"; só clica se estiver desligado e não
  publica sem o rótulo) → **Compartilhar**.
- A descrição sempre diz que o link está na bio
  ("🔗 Link na bio para garantir o seu!"), sem duplicar se o
  título/descrição já disserem "link na bio", mantendo título
  (≤100 caracteres), descrição, hashtags e link de afiliado.
