// Mais: conta de quem está usando e atalhos para importar, configurar e sair.
import { STREAMLIT } from "./config.js";
import { esc } from "./ui.js";

export default {
  id: "mais",
  titulo: "Mais",
  desenhar(ctx) {
    const { nome, email } = ctx.estado;
    return `
      <div class="perfil"><span class="avatar grande">${esc((nome || "?").charAt(0).toUpperCase())}</span>
        <div><b>${esc(nome)}</b><small>${esc(email)}</small></div></div>
      <nav class="menu-lista">
        <a href="#importar"><span aria-hidden="true">📥</span><span><b>Importar extrato</b><small>OFX ou CSV do banco e do cartão</small></span><i>›</i></a>
        <a href="#investimentos"><span aria-hidden="true">📈</span><span><b>Investimentos</b><small>Saldo, rendimento e aplicações</small></span><i>›</i></a>
        <a href="#config"><span aria-hidden="true">⚙️</span><span><b>Configurações</b><small>Contas, cartões, saldo e regras</small></span><i>›</i></a>
        ${STREAMLIT ? `<a href="${STREAMLIT}" target="_blank" rel="noopener"><span aria-hidden="true">💻</span><span><b>Abrir no computador</b><small>Versão completa, com cópia de segurança</small></span><i>↗</i></a>` : ""}
        <button data-acao="atualizar"><span aria-hidden="true">🔄</span><span><b>Atualizar dados</b></span></button>
        <button data-acao="sair"><span aria-hidden="true">🚪</span><span><b>Sair</b></span></button>
      </nav>`;
  },
};
