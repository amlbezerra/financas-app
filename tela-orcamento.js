// Orçamento: previsto x executado por item, com selos de pago, a pagar e acima do previsto.
import * as L from "./logica.js";
import { abrirFolha, aviso, chipsCategorias, confirmar, esc, fecharFolha, icone } from "./ui.js";

let dados = null, semeado = false;

const paraCampo = (c) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
const NOME_AUTO = { cartao: "Cartão de crédito", outros: "Outras despesas" };
const nomeDe = (it) => NOME_AUTO[it.papel] ?? it.nome;
const COR = { pago: "#2F7D5B", ok: "#2F7D5B", acima: "#B23A3A", atrasada: "#B23A3A", vence: "#C08A1E" };

export default {
  id: "orcamento",
  comMes: true,
  comBotaoLancar: true,

  async carregar(ctx) {
    const mes = ctx.estado.mes;
    if (dados?.mes !== mes) { dados = null; ctx.redesenhar(); }
    if (!semeado) {
      if (await ctx.api.semearOrcamento()) {
        aviso("Criei os itens sugeridos. Toque em cada um para preencher o previsto.");
        await ctx.recarregarCadastros();
      }
      semeado = true;
    }
    const [itens, ajustes, lancamentos] = await Promise.all([
      ctx.api.itensOrcamento(), ctx.api.ajustesOrcamento(mes), ctx.api.lancamentosDoMes(mes)]);
    if (ctx.estado.mes !== mes) return;
    dados = { mes, ...L.execucaoOrcamento(itens, ajustes, lancamentos, ctx.estado.categorias,
      ctx.estado.contas, mes, L.hojeISO()) };
  },

  desenhar(ctx) {
    if (!dados || dados.mes !== ctx.estado.mes) return `<p class="vazio">Carregando…</p>`;
    const its = dados.itens;
    if (!its.length) {
      return `<p class="vazio">Nenhum item no orçamento.</p>
        <button class="mais" data-acao="novo-item">+ Adicionar item</button>`;
    }
    const previsto = its.reduce((s, i) => s + i.previsto, 0);
    const executado = its.reduce((s, i) => s + i.executado, 0);
    const fixas = its.filter((i) => !i.variavel);
    const pagas = fixas.filter((i) => i.executado > 0).length;
    const falta = its.reduce((s, i) => s + Math.max(i.previsto - i.executado, 0), 0);
    const acima = its.reduce((s, i) => s + (i.previsto ? Math.max(i.executado - i.previsto, 0) : 0), 0);
    const pct = previsto ? Math.min(executado / previsto * 100, 100) : 0;
    const podePagar = ctx.estado.mes <= L.mesDe(L.hojeISO());

    return `
      <div class="orc-resumo">
        <div><span class="orc-grande">${L.brl(executado)}</span><span class="orc-de">de ${L.brl(previsto)}</span></div>
        <div class="orc-barra"><i style="width:${pct.toFixed(1)}%;background:${previsto && executado > previsto ? "var(--saida)" : "var(--entrada)"}"></i></div>
        <div class="orc-stats">
          <div><span>Contas fixas pagas</span><b>${pagas} de ${fixas.length}</b></div>
          <div><span>Ainda por sair</span><b>${L.brl(falta)}</b></div>
          ${acima ? `<div><span>Acima do previsto</span><b class="txt-saida">${L.brl(acima)}</b></div>` : ""}
        </div>
      </div>
      ${previsto === 0 ? `<div class="aviso"><i></i>Toque em cada item para preencher o valor previsto</div>` : ""}
      <div class="orc-lista">${its.map((it) => {
        const barra = (it.variavel || (it.previsto && it.executado > it.previsto)) && it.previsto
          ? `<div class="orc-barra fina"><i style="width:${Math.min(it.executado / it.previsto * 100, 100).toFixed(1)}%;background:${COR[it.classe] ?? "#B9C2B6"}"></i></div>` : "";
        const nota = it.papel === "cartao" ? `Compras sem item próprio · fatura ${L.brl(dados.faturaTotal)}`
          : it.papel === "outros" ? "Gastos da conta sem item próprio" : "";
        const detalhe = [it.detalhe, nota, it.ajustadoNoMes ? "previsto só deste mês" : ""].filter(Boolean).join(" · ");
        const pagar = it.papel === "normal" && !it.variavel && it.executado === 0 && it.previsto > 0 && podePagar;
        return `<div class="orc-item">
          <button class="orc-toque" data-acao="item" data-valor="${it.id}">
            ${icone(it.papel === "cartao" ? "Cartão" : it.papel === "outros" ? "Sem categoria"
              : ctx.estado.categorias.get(it.categoria_id)?.nome ?? it.nome)}
            <span class="orc-meio">
              <span class="orc-linha"><span class="orc-nome">${esc(nomeDe(it))}</span>
                <span class="pilula ${it.classe}">${esc(it.rotulo)}</span></span>
              <span class="orc-valores">${L.brl(it.executado)} <small>de ${L.brl(it.previsto)}</small></span>
              ${barra}
              ${detalhe ? `<span class="orc-det ${it.classe === "acima" || /acima/.test(it.detalhe) ? "txt-saida" : ""}">${esc(detalhe)}</span>` : ""}
            </span>
          </button>
          ${pagar ? `<button class="pagar" data-acao="pagar" data-valor="${it.id}">Pagar</button>` : ""}
        </div>`;
      }).join("")}</div>
      <button class="mais" data-acao="novo-item">+ Adicionar item</button>`;
  },

  acao(a, alvo, ctx) {
    const item = dados?.itens.find((i) => i.id === Number(alvo.dataset.valor));
    if (a === "pagar" && item) pagar(item, ctx);
    if (a === "item" && item) editar(item, ctx);
    if (a === "novo-item") editar(null, ctx);
  },
  limpar() { dados = null; semeado = false; },
};

async function pagar(item, ctx) {
  const mes = ctx.estado.mes;
  const cands = item.categoria_id != null
    ? (await ctx.api.possiveisPagamentos(mes, item.previsto, ctx.estado.contas)).slice(0, 5) : [];
  if (cands.length) {
    let escolhido = null;
    const html = () => `<p class="texto-folha">Encontrei no extrato ${cands.length > 1 ? "gastos parecidos" : "um gasto parecido"}, ainda sem categoria. Se for este, ele passa a contar em <b>${esc(nomeDe(item))}</b>, sem criar lançamento repetido.</p>
      ${cands.map((l) => `<button class="opcao" data-acao="escolher" data-valor="${l.id}" aria-pressed="${escolhido === l.id}">
        <span class="radio"></span><span><b>${esc(l.descricao || "Sem descrição")}</b>
        <small>${L.brl(l.valor_centavos)} · ${l.data.slice(8, 10)}/${l.data.slice(5, 7)} · ${esc(ctx.estado.contasMap.get(l.conta_id)?.nome ?? "")}</small></span></button>`).join("")}
      <button class="salvar" data-acao="usar" ${escolhido ? "" : "disabled"}>É este</button>
      <button class="secundario" data-acao="novo">Não, registrar um pagamento novo</button>`;
    abrirFolha({
      titulo: `Já pagou ${nomeDe(item)}?`, html: html(),
      acao: async (a, alvo, folha) => {
        if (a === "escolher") { escolhido = Number(alvo.dataset.valor); folha.redesenhar(html()); }
        if (a === "usar") {
          alvo.disabled = true;
          await ctx.api.definirCategoria(escolhido, item.categoria_id);
          fecharFolha();
          aviso(`Pagamento ligado a ${nomeDe(item)}.`);
          ctx.recarregar();
        }
        if (a === "novo") { fecharFolha(true); novoPagamento(item, ctx); }
      },
    });
    return;
  }
  novoPagamento(item, ctx);
}

function novoPagamento(item, ctx) {
  const hoje = L.hojeISO();
  const data = ctx.estado.mes === L.mesDe(hoje) ? hoje : `${ctx.estado.mes}-${String(item.dia || 1).padStart(2, "0")}`;
  ctx.abrirLancamento({ titulo: `Pagar ${nomeDe(item)}`, valor: item.previsto, categoriaId: item.categoria_id,
    descricao: nomeDe(item), data, soCorrente: true });
}

function editar(item, ctx) {
  const novo = !item;
  const normal = novo || item.papel === "normal";
  const mes = ctx.estado.mes;
  const e = { nome: item ? nomeDe(item) : "", categoria: item?.categoria_id ?? null, variavel: item?.variavel ?? false };
  const html = () => `
    ${!novo ? `<div class="orc-info"><span class="pilula ${item.classe}">${esc(item.rotulo)}</span>
      <span>${L.brl(item.executado)} de ${L.brl(item.previsto)} em ${esc(L.nomeMes(mes))}</span></div>` : ""}
    ${!novo && item.papel === "normal" && !item.variavel && item.executado === 0 && item.previsto > 0 && mes <= L.mesDe(L.hojeISO())
      ? `<button class="salvar claro" data-acao="pagar">Registrar pagamento</button>` : ""}
    ${normal ? `<div class="campo"><label for="o-nome">Nome do item</label>
      <input id="o-nome" type="text" value="${esc(e.nome)}" placeholder="Ex.: Escola"></div>` : ""}
    ${normal ? `<div class="campo"><span class="rotulo">Categoria</span>
        <div class="chips">${chipsCategorias(ctx.estado.categorias, e.categoria)}</div>
        <input id="o-cat-nova" type="text" placeholder="Nome da nova categoria" ${e.categoria === "nova" ? "" : "hidden"}
               aria-label="Nova categoria" class="espaco"></div>
      <label class="alternar"><input type="checkbox" id="o-var" ${e.variavel ? "checked" : ""}>
        <span><b>Gasto variável</b><small>Muda de um mês para o outro, como combustível</small></span></label>`
      : `<p class="texto-folha">${item.papel === "cartao" ? "Soma as compras do cartão que não têm item próprio."
          : "Soma os gastos da conta que não têm item próprio."}</p>`}
    <div class="linha2">
      <div class="campo"><label for="o-prev">Previsto por mês (R$)</label>
        <input id="o-prev" type="text" inputmode="decimal" value="${paraCampo(item?.previstoPadrao)}" placeholder="0,00"></div>
      <div class="campo"><label for="o-dia">Vence dia</label>
        <input id="o-dia" type="text" inputmode="numeric" value="${item?.dia ?? ""}" placeholder="—" class="curto"></div>
    </div>
    ${!novo ? `<div class="campo"><label for="o-mes">Previsto só de ${esc(L.nomeMes(mes))} (R$)</label>
      <input id="o-mes" type="text" inputmode="decimal" value="${item.ajustadoNoMes ? paraCampo(item.previsto) : ""}"
             placeholder="Igual aos outros meses">
      <small class="ajuda">Para um mês diferente, como IPVA ou coparticipação maior.</small></div>` : ""}
    <p class="erro" id="o-erro"></p>
    <button class="salvar" data-acao="salvar">${novo ? "Adicionar item" : "Salvar"}</button>
    ${!novo ? `<button class="secundario perigo-txt" data-acao="remover">Remover item</button>` : ""}`;

  abrirFolha({
    titulo: novo ? "Novo item" : nomeDe(item), html: html(),
    acao: async (a, alvo, folha) => {
      const guardarCampos = () => {
        e.nome = document.getElementById("o-nome")?.value ?? e.nome;
        e.variavel = document.getElementById("o-var")?.checked ?? e.variavel;
        e.prev = document.getElementById("o-prev").value; e.dia = document.getElementById("o-dia").value;
        e.mes = document.getElementById("o-mes")?.value; e.catNova = document.getElementById("o-cat-nova")?.value;
      };
      const devolverCampos = () => {
        document.getElementById("o-prev").value = e.prev ?? ""; document.getElementById("o-dia").value = e.dia ?? "";
        if (document.getElementById("o-mes")) document.getElementById("o-mes").value = e.mes ?? "";
        if (document.getElementById("o-cat-nova")) document.getElementById("o-cat-nova").value = e.catNova ?? "";
      };
      if (a === "cat" || a === "cat-nova") {
        guardarCampos();
        e.categoria = a === "cat-nova" ? "nova" : Number(alvo.dataset.valor);
        if (!e.nome.trim() && a === "cat") e.nome = ctx.estado.categorias.get(e.categoria)?.nome ?? "";
        folha.redesenhar(html()); devolverCampos();
        if (a === "cat-nova") document.getElementById("o-cat-nova").focus();
      }
      if (a === "pagar") { fecharFolha(true); pagar(item, ctx); }
      if (a === "remover") {
        if (await confirmar({ titulo: "Remover item", texto: `Tirar <b>${esc(nomeDe(item))}</b> do orçamento? Os lançamentos continuam.${item.papel !== "normal" ? " Os gastos que ele somava deixam de aparecer no orçamento." : ""}`,
                              botao: "Remover", perigo: true })) {
          await ctx.api.removerItem(item.id);
          aviso("Item removido.");
          ctx.recarregar();
        }
      }
      if (a === "salvar") {
        guardarCampos();
        const erro = (t) => { document.getElementById("o-erro").textContent = t; };
        const prev = e.prev.trim() ? L.centavosDeTexto(e.prev) : 0;
        const dia = e.dia.trim() ? Number(e.dia) : null;
        const doMes = e.mes?.trim() ? L.centavosDeTexto(e.mes) : null;
        const doMesFinal = doMes === prev ? null : doMes;   // igual ao padrão: sem ajuste
        if (Number.isNaN(prev) || prev < 0) return erro("Previsto inválido. Use, por exemplo, 1.200,00.");
        if (dia !== null && !(Number.isInteger(dia) && dia >= 1 && dia <= 31)) return erro("O dia de vencimento vai de 1 a 31.");
        if (Number.isNaN(doMes)) return erro("Previsto do mês inválido.");
        if (normal && e.categoria == null) return erro("Escolha a categoria que alimenta este item.");
        alvo.disabled = true;
        try {
          let catId = e.categoria;
          if (catId === "nova") { catId = (await ctx.api.criarCategoria(e.catNova ?? "")).id; await ctx.recarregarCadastros(); }
          const nome = NOME_AUTO[item?.papel] ?? (e.nome.trim() || ctx.estado.categorias.get(catId)?.nome || "Item");
          await ctx.api.salvarItem({ id: item?.id, papel: item?.papel ?? "normal", nome, categoria_id: catId,
            variavel: e.variavel, previsto_centavos: prev, dia_vencimento: dia });
          if (!novo && doMesFinal !== (item.ajustadoNoMes ? item.previsto : null)) {
            await ctx.api.salvarPrevistoMes(item.id, mes, doMesFinal);
          }
          fecharFolha();
          aviso(novo ? "Item adicionado." : "Orçamento salvo.");
          ctx.recarregar();
        } catch (err) { erro(err.message); alvo.disabled = false; }
      }
    },
  });
}
