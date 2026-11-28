// Revisar: o que o app não resolveu sozinho — escolher par do extrato, categorizar, cancelar pendentes.
import * as L from "./logica.js";
import { verificarDuplicata } from "./detalhe.js";
import { abrirFolha, aviso, chipsCategorias, confirmar, esc, fecharFolha, icone, linhaMovimento } from "./ui.js";

let dados = null;
const escolhas = new Map();
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export default {
  id: "revisar",
  titulo: "Revisar",

  async carregar(ctx) {
    const [revisao, semCategoria, pendentes] = await Promise.all([
      ctx.api.linhasEmRevisao(), ctx.api.semCategoria(), ctx.api.pendentesSemExtrato()]);
    dados = { revisao, semCategoria, pendentes };
    ctx.definirContagem(revisao.length + semCategoria.length);
  },

  desenhar(ctx) {
    if (!dados) return `<p class="vazio">Carregando…</p>`;
    const { revisao, semCategoria, pendentes } = dados;
    const contas = ctx.estado.contasMap, cats = ctx.estado.categorias;
    if (!revisao.length && !semCategoria.length && !pendentes.length) {
      return `<div class="tudo-certo"><span aria-hidden="true">✅</span><h2>Tudo em dia</h2>
        <p>Nada para revisar. Quando importar um extrato, o que precisar de atenção aparece aqui.</p></div>`;
    }
    let html = "";
    if (revisao.length) {
      html += `<section><h2>Qual destes é o lançamento?</h2>
        <p class="sub">O extrato trouxe um valor que bate com mais de um lançamento de vocês.</p>
        ${revisao.map(({ linha, candidatos }) => {
          const sel = escolhas.get(linha.id);
          const opcao = (valor, titulo, sub) => `<button class="opcao" data-acao="escolher" data-linha="${linha.id}"
            data-valor="${valor}" aria-pressed="${sel === valor}"><span class="radio"></span>
            <span><b>${esc(titulo)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span></button>`;
          return `<div class="cartao">
            <div class="cartao-topo"><b>${esc(linha.descricao || "Sem descrição")}</b>
              <span class="num">${L.brl(linha.valor_centavos, { sinal: true })}</span></div>
            <div class="cartao-sub">${dm(linha.data)} · ${esc(contas.get(linha.conta_id)?.nome ?? "")}</div>
            ${candidatos.map((c) => opcao(String(c.id), c.descricao || "Sem descrição",
              [cats.get(c.categoria_id)?.nome, dm(c.data), c.autor].filter(Boolean).join(" · "))).join("")}
            ${opcao("novo", "Nenhum, é um gasto novo", "Entra como lançamento separado")}
            <button class="salvar pequeno" data-acao="confirmar" data-linha="${linha.id}" ${sel ? "" : "disabled"}>Confirmar</button>
          </div>`;
        }).join("")}</section>`;
    }
    if (semCategoria.length) {
      html += `<section><h2>Sem categoria <span class="contador">${semCategoria.length}</span></h2>
        <p class="sub">Toque para escolher. Dá para criar uma regra e resolver vários de uma vez.</p>
        ${semCategoria.map((l) => `<button class="linha-toque" data-acao="categorizar" data-valor="${l.id}">
          ${linhaMovimento(l, { categorias: cats, contas, extra: `<span class="chev" aria-hidden="true">›</span>` })}</button>`).join("")}
      </section>`;
    }
    if (pendentes.length) {
      html += `<section><h2>Lançados, mas não vieram no extrato</h2>
        <p class="sub">Pode ser estorno, compra cancelada ou valor digitado diferente.</p>
        ${pendentes.map((p) => `<div class="cartao linha">
          ${icone(cats.get(p.categoria_id)?.nome)}
          <div class="mov-txt"><div class="mov-desc">${esc(p.descricao || "Sem descrição")}</div>
            <div class="mov-meta"><span>${L.brl(p.valor_centavos)}</span><span>${dm(p.data)}</span>
            <span>${esc(contas.get(p.conta_id)?.nome ?? "")}</span>${p.autor ? `<span>${esc(p.autor)}</span>` : ""}</div></div>
          <button class="chip" data-acao="cancelar" data-valor="${p.id}">Cancelar</button></div>`).join("")}
      </section>`;
    }
    return html;
  },

  async acao(a, alvo, ctx) {
    const v = alvo.dataset.valor;
    if (a === "escolher") { escolhas.set(Number(alvo.dataset.linha), v); ctx.redesenhar(); }
    if (a === "confirmar") {
      const id = Number(alvo.dataset.linha);
      const item = dados.revisao.find((r) => r.linha.id === id);
      alvo.disabled = true;
      try {
        await ctx.api.resolverRevisao(item.linha, escolhas.get(id) === "novo" ? null : Number(escolhas.get(id)));
        escolhas.delete(id);
        aviso("Pronto.");
      } catch (e) { aviso(e.message); }
      ctx.recarregar();
    }
    if (a === "categorizar") categorizar(dados.semCategoria.find((l) => l.id === Number(v)), ctx);
    if (a === "cancelar") {
      const p = dados.pendentes.find((x) => x.id === Number(v));
      if (await confirmar({ titulo: "Cancelar lançamento",
          texto: `<b>${esc(p.descricao || "Sem descrição")}</b>, ${L.brl(p.valor_centavos)} em ${dm(p.data)}, sai das contas do mês. Ele continua guardado como cancelado.`,
          botao: "Cancelar lançamento", perigo: true })) {
        await ctx.api.cancelarLancamento(p.id);
        aviso("Lançamento cancelado.");
        ctx.recarregar();
      }
    }
  },
  limpar() { dados = null; escolhas.clear(); },
};

function categorizar(l, ctx) {
  let cat = null;
  let usarRegra = true;
  let padrao = L.padraoSugerido(l.descricao);
  const html = () => `
    <div class="cartao-topo"><b>${esc(l.descricao || "Sem descrição")}</b>
      <span class="num">${L.brl(l.valor_centavos, { sinal: true })}</span></div>
    <div class="cartao-sub espaco">${dm(l.data)} · ${esc(ctx.estado.contasMap.get(l.conta_id)?.nome ?? "")}</div>
    <div class="campo"><span class="rotulo">Categoria</span>
      <div class="chips">${chipsCategorias(ctx.estado.categorias, cat)}</div>
      <input id="r-nova" type="text" placeholder="Nome da nova categoria" ${cat === "nova" ? "" : "hidden"} class="espaco"
             aria-label="Nova categoria"></div>
    <label class="alternar"><input type="checkbox" id="r-regra" ${usarRegra ? "checked" : ""}>
      <span><b>Usar sempre que aparecer este texto</b><small>Vale para os outros sem categoria e para as próximas importações</small></span></label>
    <div class="campo" ${usarRegra ? "" : "hidden"} id="r-padrao-campo">
      <input id="r-padrao" type="text" value="${esc(padrao)}" aria-label="Texto da regra" autocapitalize="characters"></div>
    <p class="erro" id="r-erro"></p>
    <button class="salvar" data-acao="salvar">Salvar</button>`;
  abrirFolha({
    titulo: "Escolher categoria", html: html(),
    acao: async (a, alvo, folha) => {
      const ler = () => {
        usarRegra = document.getElementById("r-regra").checked;
        padrao = document.getElementById("r-padrao").value;
        return document.getElementById("r-nova").value;
      };
      if (a === "cat" || a === "cat-nova") {
        const nova = ler();
        cat = a === "cat-nova" ? "nova" : Number(alvo.dataset.valor);
        folha.redesenhar(html());
        document.getElementById("r-nova").value = nova;
        if (cat === "nova") document.getElementById("r-nova").focus();
      }
      if (a === "salvar") {
        const nova = ler();
        const erro = (t) => { document.getElementById("r-erro").textContent = t; };
        if (cat == null) return erro("Escolha uma categoria.");
        if (usarRegra && padrao.trim().length < 3) return erro("O texto da regra precisa ter pelo menos 3 letras.");
        alvo.disabled = true;
        try {
          let catId = cat;
          if (cat === "nova") { catId = (await ctx.api.criarCategoria(nova)).id; await ctx.recarregarCadastros(); }
          await ctx.api.definirCategoria(l.id, catId);
          const outros = usarRegra ? await ctx.api.aplicarRegra(padrao, catId) : 0;
          fecharFolha();
          aviso(outros ? `Categoria salva e aplicada em mais ${outros} lançamento${outros > 1 ? "s" : ""}.` : "Categoria salva.");
          if (usarRegra) await ctx.recarregarCadastros();
          await verificarDuplicata(ctx, l);
          ctx.recarregar();
        } catch (e) { erro(e.message); alvo.disabled = false; }
      }
    },
    aoAbrir: (folha) => {
      folha.el.addEventListener("change", (ev) => {
        if (ev.target.id === "r-regra") {
          document.getElementById("r-padrao-campo").hidden = !ev.target.checked;
        }
      });
    },
  });
}
