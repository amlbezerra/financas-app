// Configurações: contas e cartões, saldo de partida, início do mês e regras de categoria.
import * as L from "./logica.js";
import { abrirFolha, aviso, confirmar, esc, fecharFolha } from "./ui.js";

let regras = null;

export default {
  id: "config",
  titulo: "Configurações",
  voltar: "mais",

  async carregar(ctx) { regras = await ctx.api.regras(); },

  desenhar(ctx) {
    const cats = ctx.estado.categorias;
    return `
      <section><h2>Contas e cartões</h2>
        ${ctx.estado.contas.map((c) => `<div class="cartao linha">
          <span class="ico" style="background:#23463C1A">${c.tipo === "cartao" ? "💳" : "🏦"}</span>
          <div class="mov-txt"><div class="mov-desc"><b>${esc(c.nome)}</b></div>
            <div class="mov-meta">${c.tipo === "cartao" ? `<span>Cartão · fecha dia ${c.dia_fechamento}</span>`
              : `<span>Conta corrente</span>${c.saldo_inicial_data ? `<span>partida ${L.brl(c.saldo_inicial_centavos)} em ${c.saldo_inicial_data.slice(8, 10)}/${c.saldo_inicial_data.slice(5, 7)}/${c.saldo_inicial_data.slice(0, 4)}</span>` : ""}`}</div></div>
          ${c.tipo === "corrente" ? `<button class="chip" data-acao="saldo" data-valor="${c.id}">Saldo</button>` : ""}</div>`).join("")
          || `<p class="vazio">Nenhuma conta ainda.</p>`}
        <button class="mais" data-acao="nova-conta">+ Adicionar conta ou cartão</button>
      </section>
      <section><h2>Período de "Meus gastos"</h2>
        <div class="cartao linha"><div class="mov-txt"><div class="mov-desc">O mês começa no dia <b>${ctx.estado.diaInicio}</b></div>
          <div class="mov-meta"><span>Use o dia em que o salário cai, por exemplo</span></div></div>
          <div class="passo"><button data-acao="dia" data-valor="-1" aria-label="Dia anterior">−</button>
            <button data-acao="dia" data-valor="1" aria-label="Dia seguinte">+</button></div></div>
      </section>
      <section><h2>Regras de categoria</h2>
        <p class="sub">Quando o texto aparece no extrato, o lançamento já entra com a categoria. Crie novas regras pela tela Revisar.</p>
        ${regras == null ? `<p class="vazio">Carregando…</p>` : regras.length ? regras.map((r) => `<div class="cartao linha">
          <div class="mov-txt"><div class="mov-desc"><b>${esc(r.padrao)}</b></div>
            <div class="mov-meta"><span>${L.icone(cats.get(r.categoria_id)?.nome)} ${esc(cats.get(r.categoria_id)?.nome ?? "?")}</span></div></div>
          <button class="fechar" data-acao="remover-regra" data-valor="${r.id}" aria-label="Remover regra ${esc(r.padrao)}">✕</button></div>`).join("")
          : `<p class="vazio">Nenhuma regra ainda.</p>`}
      </section>`;
  },

  async acao(a, alvo, ctx) {
    const v = alvo.dataset.valor;
    if (a === "nova-conta") novaConta(ctx);
    if (a === "dia") {
      const dia = Math.min(28, Math.max(1, ctx.estado.diaInicio + Number(v)));
      ctx.estado.diaInicio = dia;
      ctx.redesenhar();
      await ctx.api.gravarAjuste("dia_inicio_mes", dia);
    }
    if (a === "saldo") saldo(ctx.estado.contasMap.get(Number(v)), ctx);
    if (a === "remover-regra") {
      const r = regras.find((x) => x.id === Number(v));
      if (await confirmar({ titulo: "Remover regra", texto: `Parar de categorizar automaticamente <b>${esc(r.padrao)}</b>? O que já foi categorizado não muda.`, botao: "Remover", perigo: true })) {
        await ctx.api.removerRegra(r.id);
        regras = regras.filter((x) => x.id !== r.id);
        ctx.redesenhar();
      }
    }
  },
  limpar() { regras = null; },
};

function saldo(conta, ctx) {
  abrirFolha({
    titulo: `Saldo de ${conta.nome}`,
    html: `<p class="texto-folha">Normalmente vem do extrato. Use só para corrigir o ponto de partida do saldo.</p>
      <div class="linha2">
        <div class="campo"><label for="s-data">Saldo ao fim do dia</label>
          <input id="s-data" type="date" value="${conta.saldo_inicial_data ?? L.hojeISO()}"></div>
        <div class="campo"><label for="s-valor">Valor (R$)</label>
          <input id="s-valor" type="text" inputmode="decimal" value="${conta.saldo_inicial_centavos != null ? (conta.saldo_inicial_centavos / 100).toFixed(2).replace(".", ",") : ""}"></div>
      </div>
      <p class="erro" id="s-erro"></p>
      <button class="salvar" data-acao="salvar">Gravar saldo</button>`,
    acao: async (a, alvo) => {
      if (a !== "salvar") return;
      const data = document.getElementById("s-data").value;
      const valor = L.centavosDeTexto(document.getElementById("s-valor").value);
      if (!data || Number.isNaN(valor)) { document.getElementById("s-erro").textContent = "Preencha a data e o valor."; return; }
      alvo.disabled = true;
      await ctx.api.definirSaldoInicial(conta.id, data, valor);
      fecharFolha();
      aviso("Saldo gravado.");
      await ctx.recarregarCadastros();
      ctx.redesenhar();
    },
  });
}

function novaConta(ctx) {
  let tipo = "corrente";
  const html = () => `
    <div class="tipo" role="group" aria-label="Tipo de conta">
      <button data-acao="tipo" data-valor="corrente" aria-pressed="${tipo === "corrente"}">Conta corrente</button>
      <button data-acao="tipo" data-valor="cartao" aria-pressed="${tipo === "cartao"}">Cartão de crédito</button>
    </div>
    <div class="campo"><label for="n-nome">Nome</label>
      <input id="n-nome" type="text" placeholder="${tipo === "cartao" ? "Ex.: Nubank da Ana" : "Ex.: Banco do Brasil"}"></div>
    ${tipo === "cartao" ? `<div class="campo"><label for="n-fech">Dia de fechamento da fatura</label>
      <input id="n-fech" type="text" inputmode="numeric" class="curto" placeholder="5"></div>` : ""}
    <p class="erro" id="n-erro"></p>
    <button class="salvar" data-acao="criar">Adicionar</button>`;
  abrirFolha({
    titulo: "Nova conta ou cartão", html: html(),
    acao: async (a, alvo, folha) => {
      if (a === "tipo") {
        const nome = document.getElementById("n-nome").value;
        tipo = alvo.dataset.valor; folha.redesenhar(html());
        document.getElementById("n-nome").value = nome;
      }
      if (a === "criar") {
        const nome = document.getElementById("n-nome").value;
        const fech = Number(document.getElementById("n-fech")?.value);
        try {
          if (tipo === "cartao" && !(fech >= 1 && fech <= 31)) throw new Error("Informe o dia de fechamento (1 a 31).");
          alvo.disabled = true;
          await ctx.api.criarConta({ nome, tipo, dia_fechamento: fech || null });
          fecharFolha();
          aviso("Conta adicionada.");
          await ctx.recarregarCadastros();
          ctx.redesenhar();
        } catch (e) {
          alvo.disabled = false;
          document.getElementById("n-erro").textContent = /duplicate|unique/i.test(e.message) ? "Já existe uma conta com esse nome." : e.message;
        }
      }
    },
  });
}
