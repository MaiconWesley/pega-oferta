import { KeyRound } from "lucide-react";
import { Chaves } from "@/components/conexoes/chaves";

export const dynamic = "force-dynamic";

const ENDERECOS = [
  ["GET", "/api/v1/status", "Como está o painel (nível: Só ver)"],
  ["GET", "/api/v1/grupos", "Números e grupos do WhatsApp (nível: Só ver)"],
  ["GET", "/api/v1/ofertas", "Últimas ofertas da fila (nível: Só ver)"],
  ["POST", "/api/v1/ofertas", "Criar oferta na fila (nível: Mexer na fila)"],
  ["POST", "/api/v1/disparar", "Mandar oferta nos grupos agora (nível: Enviar)"],
  ["GET", "/api/v1/cupons", "Ver cupons salvos (nível: Só ver)"],
  ["POST", "/api/v1/cupons", "Salvar cupom (nível: Mexer na fila)"],
  ["POST", "/api/v1/csv-grupos", "Salvar linha nas listas CSV dos grupos (nível: Mexer na fila)"],
  ["GET", "/api/v1/csv-grupos?grupo=papelaria", "Lista CSV do grupo: papelaria, beleza-casa-cozinha ou moda-plusize-beleza (sem chave, dados de vitrine)"],
] as const;

const QUEM_USA = [
  ["Só ver", "Programas que só consultam: status, ofertas, grupos e cupons. Não muda nada."],
  ["Mexer na fila", "Extensão oficial do Chrome, Coletor ML — Ofertas por Grupo e app Android Lançar Oferta. Também é o nível para salvar linhas nas listas CSV dos grupos."],
  ["Enviar", "Quem pode postar na hora, como o botão Disparar agora da extensão oficial. Continua dentro do seu horário e dos seus limites."],
] as const;

export default function PaginaConfiguracoesApi() {
  return (
    <div className="linhas" style={{ textAlign: "left", maxWidth: 760, margin: "0 auto" }}>
      <h2 style={{ fontFamily: "var(--font-display)", fontSize: 28, fontWeight: 700, letterSpacing: "-0.03em", display: "flex", alignItems: "center", gap: 10 }}>
        <KeyRound className="h-7 w-7" aria-hidden /> API
      </h2>
      <p style={{ marginTop: 8, lineHeight: 1.55 }}>
        As chaves que ligam outros programas a este painel: extensões do Chrome, o aplicativo do celular e
        programas de IA. Cada chave tem um nível do que ela pode fazer. A chave nova aparece inteira uma vez só,
        na hora de criar — copie e guarde. As extensões e o aplicativo ficam na página{" "}
        <a href="/download"><strong>Download</strong></a>.
      </p>

      <section style={{ marginTop: 36 }}>
        <h3 style={{ marginTop: 0 }}>Chaves</h3>
        <Chaves />
      </section>

      <section style={{ marginTop: 36 }}>
        <h3 style={{ marginTop: 0 }}>Quem usa cada nível</h3>
        <ul>
          {QUEM_USA.map(([nivel, uso]) => (
            <li key={nivel}>
              <span>
                <b>{nivel}</b>
                <small>{uso}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section style={{ marginTop: 36 }}>
        <h3 style={{ marginTop: 0 }}>Endereços</h3>
        <ul className="enderecos">
          {ENDERECOS.map(([metodo, caminho, faz]) => (
            <li key={`${metodo} ${caminho}`}>
              <span>{faz}</span>
              <code>{`${metodo} ${caminho}`}</code>
            </li>
          ))}
        </ul>
        <p style={{ marginTop: 12, lineHeight: 1.55 }}>
          Exemplo de uso, trocando SUA_CHAVE pela chave criada acima e o endereço pelo deste painel:
        </p>
        <pre className="codigo">
          {`curl -X POST https://ofertas.mwms.com.br/api/v1/ofertas \\
  -H "Authorization: Bearer SUA_CHAVE" \\
  -H "Content-Type: application/json" \\
  -d '{"titulo": "SSD 1TB", "preco": "349,00", "url": "https://www.amazon.com.br/dp/B0BBWH1R8H", "prioridade": "inicio"}'`}
        </pre>
      </section>
    </div>
  );
}
