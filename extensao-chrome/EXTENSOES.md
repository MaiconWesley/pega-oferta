# Extensões Chrome do painel de ofertas

A raiz desta pasta (`manifest.json`, `popup.html`, `popup.js`) é a
**extensão oficial Pega Oferta** de 1 clique. As demais extensões de
ofertas/afiliado ficam em subpastas, uma por extensão:

| Pasta | Extensão | Versão |
|---|---|---|
| `coletor-ml-ofertas-grupos/` | Coletor ML — Ofertas por Grupo | 1.1.0 |
| `copiador-ml-listas/` | Copiador de Listas do Mercado Livre | 1.6.0 |
| `vitrine-ml-lista/` | Vitrine Ofertas para Lista do Mercado Livre (Minhas Recomendações) | 1.4.0 |
| `pinterest-pin-a-pin/` | Pinterest Pin a Pin | 1.1.2 |
| `pinterest-bulk/` | Pinterest Bulk — Importar CSV Automático | 1.0.0 |
| `instagram/` | Instagram (publicação de achadinhos) | 1.0.5 |

Para instalar qualquer uma: `chrome://extensions`, Modo do
desenvolvedor, **Carregar sem compactação** e escolher a subpasta.
Os downloads prontos para o usuário final ficam na página `/download`
do painel.

Ícones: nas subpastas com `icons/*.png.b64`, o PNG está guardado em
base64 (mesmo padrão de `downloads/*.b64` do painel). Para restaurar:
`base64 -d icons/icon128.png.b64 > icons/icon128.png` (idem 16/48).
