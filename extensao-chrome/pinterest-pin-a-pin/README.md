# Extensão: Publicador Automático Pinterest

Publica Pins automaticamente a partir da fila no Google Drive
(`fila-publicacao.json` na pasta Videos Shopee), em **horários aleatórios**.

## Como funciona
1. A extensão verifica a fila em intervalos aleatórios
   (padrão: entre 25 e 70 minutos, só das 4h às 23h (nunca entre 23h e 4h)).
2. Para cada item pendente (máx. 20 por rodada), baixa a mídia do Drive,
   abre o Pinterest logado, sobe o vídeo/imagem, preenche título,
   descrição, hashtags, link e pasta da categoria, e clica em Publicar.
3. Pausa aleatória de 40 a 150 segundos entre publicações.
4. Marca o item como publicado no armazenamento local (não duplica).
5. Se o Pinterest mostrar aviso/limite, para a rodada na hora.

A fila é gerada pelo app de afiliado (`~/workspace/afiliado-app`):
cada item tem código, categoria, arquivo, mediaDriveId, título,
descrição, hashtags, link e status.

## Instalar no Chrome
1. Baixe e descompacte o zip da extensão.
2. Abra `chrome://extensions`, ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e selecione a pasta.
4. Faça login no Pinterest no mesmo Chrome.
5. Clique no ícone da extensão, confira o ID da fila (já vem preenchido),
   ligue **Automático** e salve. Ou use **Publicar pendentes agora**
   para testar com 1 item primeiro.

## Avisos
- Automação pode gerar limitação da conta se exagerar no volume;
  mantenha os tetos e intervalos.
- Se a tela de criar Pin mudar, os seletores em `content.js`
  podem precisar de ajuste.
- Só roda com o Chrome aberto e logado no Pinterest.

## Versão 1.0.1
- Mídia baixada pelo serviço de fundo (a busca pelo Drive a partir da página do Pinterest era bloqueada por CORS).
- Rodada mantida viva durante as pausas entre Pins.
- Erro claro no popup quando a fila/mídia do Drive não está acessível neste Chrome.

## Versão 1.0.2
- Correção da categoria/pasta: o seletor de pasta do Pinterest já vem
  preenchido com a pasta padrão da conta (ex.: "Casa, Limpeza e Jardim")
  e desabilitado até o upload; a versão anterior procurava um botão
  "Escolher pasta" que não existe, não encontrava a opção e publicava
  na pasta padrão sem avisar.
- Agora a extensão espera o seletor habilitar, abre a lista, busca pelo
  nome exato da pasta (sem confundir "Moda" com "Moda Feminina") e
  confere se a pasta selecionada é a certa antes de publicar.
- Mapa categoria -> pasta: Ferramentas -> Ferramentas e Oficina,
  Automotivo -> Carro e Moto, Eletronicos -> Eletrônicos e Áudio.
- Se não conseguir selecionar a pasta certa, NÃO publica e mostra o
  erro no popup, em vez de publicar na categoria errada.

## Versão 1.0.3
- Título limitado a no máximo 100 caracteres: truncamento seguro antes de
  preencher/publicar (corta na última palavra inteira, sem cortar no meio,
  espaços normalizados), aplicado no serviço de fundo e na tela de criação.

## Versão 1.0.4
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

## Versão 1.1.0 — planilha, papelaria, 3–5 produtos/hora
- **Fonte principal: planilha Google** (ID configurável no popup; padrão é a
  planilha de links do afiliado). Coluna 1 = nome do produto, coluna 2 =
  link de afiliado. Leitura via exportação CSV pública (`gviz/tq?tqx=out:csv`):
  a planilha precisa estar **compartilhada por link** (qualquer pessoa com o
  link pode ver) ou acessível neste Chrome logado no Google. Botão
  **Testar leitura da planilha** confere sem publicar nada.
- **Importação local** no popup: CSV (`nome,link[,imagem]`) ou JSON, para
  quando a planilha não estiver acessível. A fila antiga do Drive continua
  no código, desligada por padrão (`usarFilaDrive`).
- **Ritmo: 3 a 5 produtos por hora** em horários aleatórios — 1 produto por
  alarme, alarme sorteado a cada 12–20 minutos, só das 4h às 23h, teto de
  80 Pins/dia.
- **Categoria/pasta Papelaria** para todos os produtos (nome da pasta
  configurável no popup; se a pasta não for selecionada, não publica).
- **Pelo menos 2 imagens por produto**: como a planilha só tem nome+link, a
  extensão segue o link de afiliado até a página do produto na Shopee e
  coleta as imagens reais (og:image + galeria). Publica **2 Pins** por
  produto (imagem 1 e imagem 2, título ≤100 caracteres, 2º com sufixo
  "— detalhe"). Produto com menos de 2 imagens é **pulado** e reportado,
  nunca publicado com 1 imagem só. Se o CSV/JSON importado já trouxer
  imagens, elas são usadas primeiro.
- **Não duplica**: cada imagem publicada e cada produto completo ficam
  registrados no armazenamento local; produto completo nunca repete, e se
  o 2º Pin falhar, a próxima rodada tenta só o que falta.
- **Pausar/Retomar** continua no popup; se o Pinterest mostrar aviso/limite,
  a automação **pausa sozinha** até você retomar.
- Instalação igual: recarregar a pasta em `chrome://extensions`, conferir o
  ID da planilha, **Testar leitura**, e só depois ligar o Automático
  (teste de publicação = botão "Publicar 1 produto agora", com aprovação).

## v1.1.1 — correção "publicar não funciona"
- Causa provável: a leitura da página Shopee só pegava og:image/URLs completas;
  produtos com <2 imagens eram pulados em silêncio, um a um, sem erro visível.
- Extração de imagens ampliada (JSON embutido "images":[...], image/cover, escapes).
- Só 1 imagem real: 2º Pin usa recorte detalhe da mesma foto (nunca inventada).
- Máx. 5 produtos tentados por rodada; etapa atual + histórico de erros no popup.
- Botão "Diagnóstico da tela Criar Pin (não publica)": mostra URL, upload, pasta, campos e botões.
- Upload confirmado (título/pasta habilitam) antes de preencher; erro claro se recusar.
- URL br.pinterest.com; host s.shopee.com.br explícito.

## v1.1.2 — fluxo conferido na tela real Criar Pin
Inspeção da tela real (`br.pinterest.com/pin-creation-tool/`) mostrou por
que o publicar falhava mesmo com a leitura da planilha ok:
- **Título**: o placeholder real é **"Conte sobre..."**, não "Adicione um
  título". A v1.1.1 não achava o título e a descrição (que procurava
  "conte") caía nesse campo — Pin sem título, Publicar desabilitado.
- **Descrição**: é **contenteditable "Descreva seu Pin"**; **link**:
  placeholder **"Adicione um link"**. Seletores refeitos para a tela real.
- **Barra de Rascunhos**: abre por cima da área de criação. A extensão
  fecha a barra antes de clicar em qualquer coisa (e de novo após o upload).
- **Upload primeiro**: imagem sobe antes de preencher qualquer campo, e a
  extensão espera a **prévia aparecer e os campos/pasta habilitarem**
  (habilitado de verdade, incluindo `aria-disabled` — a v1.1.1 lia só
  `.disabled` e preenchia cedo demais; o React limpava os campos).
- **Pasta padrão "Moda"**: troca para **Papelaria** na lista e **relê o
  seletor** para confirmar; se a troca limpar título/link, repreenche e
  reconfere a pasta antes de publicar.
- **Publicar exato**: só o botão "Publicar", habilitado e pós-upload;
  **"Publicar em outra data"** (agendamento) está excluído — a v1.1.1
  casava por prefixo e podia clicar nele.
- **React**: preenchimento com setter nativo + `_valueTracker` zerado +
  `beforeinput`/`input` (InputEvent)/`change`, conferindo se o valor ficou
  no campo (com novas tentativas) em título, link, busca de pasta e
  descrição contenteditable.
- Diagnóstico no popup agora mostra rascunhos/prévia/título/descrição/
  link/pasta/Publicar com estado habilitado/desabilitado.
