# Extensão: Pinterest Bulk — Importar CSV Automático (v1.0.0)

Faz sozinha o passo a passo da importação em massa oficial do Pinterest
(conta business, até **200 Pins por CSV**):

1. **Baixa o CSV gerado** da URL configurada (site ou Drive compartilhado),
   sem cache, e valida: colunas `Title, Media URL, Pinterest board…`,
   máximo 200 Pins. Link do Drive (`drive.google.com/file/d/…`) e de
   planilha Google são convertidos automaticamente para download CSV.
2. Abre **br.pinterest.com/settings/** (Chrome logado na conta business).
3. Clica em **Importar conteúdo** no menu lateral.
4. Ao lado de **"Carregar arquivo .csv ou .txt"**, clica em **Carregar**
   (o seletor nativo de arquivos é neutralizado — quem seleciona é a extensão).
5. **Seleciona o arquivo** no `input[type=file]` via `DataTransfer`
   (ou solta na área de arrastar, se a tela só tiver dropzone) e dispara
   `input`/`change`.
6. Espera a confirmação do Pinterest (ou mostra o erro exato no registro).
   A confirmação final da importação chega por **e-mail**; os Pins saem
   agendados pela coluna `Publish date` (UTC) do CSV.

## Horários / botões
- **Automático às 07:00 e 17:00** (horário do computador): ligar no popup.
  Só roda com o Chrome aberto e logado. Depois de cada importação, o
  próximo horário é reagendado.
- **Importar agora**: baixa + envia na hora.
- **Testar download**: só baixa e valida o CSV, não abre o Pinterest.
- **Diagnóstico da tela**: abre Importar conteúdo e reporta botão/input,
  **sem enviar nada**.
- **Pausar/Retomar**: pausa persiste e bloqueia o automático.
- **Arquivo do computador**: importa um CSV local pelo seletor do popup.
- **Anti-duplicado**: hash SHA-256 do CSV; o mesmo arquivo nunca importa
  duas vezes, a menos que **Forçar** esteja marcado.
- Registro com etapa/erro fica no popup (últimos 60).

## Instalar
1. Descompacte o zip.
2. `chrome://extensions` → Modo do desenvolvedor → **Carregar sem compactação**
   → selecione a pasta `extensao-pinterest-bulk`.
3. Clique no ícone, confira a **URL do CSV**, **Testar download**,
   **Diagnóstico**, e só então **Importar agora** (1ª vez acompanhando).
4. Aprovado o teste, ligue o **Automático 07:00/17:00** e salve.

## URL padrão e pendência
Padrão: `https://melinaebielachadinhos.mwms.com.br/pinterest-bulk.csv`
— esse arquivo ainda precisa ser publicado nesse endereço (ou cole a URL
do CSV no Drive compartilhado) pelas rotinas das 07:00/17:00 que geram o
CSV bulk. Sem CSV acessível na URL, o teste de download acusa o erro.

## Avisos
- É automação da tela oficial de importação; se o Pinterest mudar a tela,
  os seletores em `content.js` podem precisar de ajuste (o Diagnóstico
  mostra o que foi encontrado).
- Respeite o limite oficial: 200 Pins/dia via CSV na conta business.
- Não confundir com catálogo de varejo (afiliado é proibido lá): isto é
  a importação de Pins comuns, com link de afiliado como destino.
