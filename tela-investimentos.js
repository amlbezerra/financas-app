// Investimentos: posição lida do relatório do BB (PDF) ou informada à mão, e as aplicações/resgates da conta.
import * as L from "./logica.js";
import { lerRelatorioBB, linhasDoPDF } from "./leitura.js";
import { abrirFolha, aviso, confirmar, esc, fecharFolha, listaPorDia } from "./ui.js";

let dados = null, lendo = false;

const dma = (iso) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";

export default {
  id: "investimentos",
  titulo: "Investimentos",
  voltar: "mais",

  async carregar(ctx) {
    const ano = L.hojeISO().slice(0, 4);
    const [posicoes, movimentos] = await Promise.all([
      ctx.api.posicoes(), ctx.api.movimentosInvestimento(`${ano}-01-01`)]);
    dados = { posicoes, movimentos, ano };
  },

  desenhar(ctx) {
    if (!dados) return `<p class="vazio">Carregando…</p>`;
    if (dados.posicoes == null) {
      return `<div class="aviso"><i></i>Falta criar a tabela de investimentos no banco. No Supabase, abra o
        <b>SQL Editor</b>, cole o conteúdo do arquivo <code>investimentos.sql</code> e toque em <b>Run</b>.</div>`;
    }
    const r = L.resumoInvestimentos(dados.posicoes);
    const topo = r ? `
      <div class="hero">
        <div class="hero-rotulo">Investido (líquido)</div>
        <div class="hero-valor">${L.brl(r.liquido)}</div>
        <div class="hero-sub">Posição de ${dma(r.data)} · bruto ${L.brl(r.bruto)}</div>
        ${r.rendimento != null ? `<div class="hero-grade">
          <div><span>Rendeu</span><b>${L.brl(r.rendimento)}</b></div>
          <div><span>Aplicado</span><b>${L.brl(r.entradas)}</b></div>
          <div><span>IR/IOF previsto</span><b>${L.brl(r.bruto - r.liquido)}</b></div>
        </div>
        <div class="hero-sub">Rendimento e aplicações de ${dma(r.inicio)} a ${dma(r.data)}</div>` : ""}
      </div>`
      : `<div class="hero"><div class="hero-rotulo">Investimentos</div>
         <div class="hero-sub">Leia o relatório de investimentos do BB (PDF) ou informe o saldo à mão.</div></div>`;

    const guardado = -dados.movimentos.reduce((s, m) => s + m.valor_centavos, 0);
    return `${topo}
      <label class="arquivo">
        <input type="file" id="inv-pdf" accept=".pdf,application/pdf" ${lendo ? "disabled" : ""}>
        <span class="arquivo-ico" aria-hidden="true">📄</span>
        <span><b>${lendo ? "Lendo o relatório…" : "Ler relatório do BB (PDF)"}</b>
          <small>App BB › Investimentos › Relatório do portfólio</small></span>
      </label>
      <button class="mais" data-acao="manual">✏️ Informar saldo à mão</button>

      ${r ? `<section><h2>Onde está aplicado</h2>${r.ativos.map((a) => `<div class="cartao linha">
          <span class="ico" style="background:#23463C1A">📈</span>
          <div class="mov-txt"><div class="mov-desc"><b>${esc(a.ativo)}</b></div>
            <div class="mov-meta"><span>bruto ${L.brl(a.bruto_centavos)}</span>${a.bruto_inicio_centavos != null
              ? `<span>rendeu ${L.brl(a.bruto_centavos - a.bruto_inicio_centavos - a.entradas_centavos + a.saidas_centavos)}</span>` : ""}</div></div>
          <b class="mov-val">${L.brl(a.liquido_centavos)}</b></div>`).join("")}</section>` : ""}

      <section><h2>Aplicações e resgates em ${dados.ano}</h2>
        ${dados.movimentos.length ? `<p class="sub">Saíram da conta para investir, em termos líquidos: <b>${L.brl(guardado)}</b></p>
          ${listaPorDia(dados.movimentos, { categorias: ctx.estado.categorias, contas: ctx.estado.contasMap })}`
          : `<p class="vazio">Nenhuma aplicação na conta este ano. Quando o extrato trouxer uma aplicação (Tesouro, CDB,
            poupança, Rende Fácil…), ela entra sozinha na categoria <b>Investimento</b>.</p>`}
      </section>

      ${r && r.historico.length ? `<section><h2>Histórico das posições</h2>${r.historico.map((h, i) => {
        const ant = r.historico[i + 1];
        return `<div class="cartao linha"><div class="mov-txt"><div class="mov-desc"><b>${dma(h.data)}</b></div>
            <div class="mov-meta"><span>bruto ${L.brl(h.bruto)}</span>${ant ? `<span>${h.liquido >= ant.liquido ? "+" : "−"}${L.brl(Math.abs(h.liquido - ant.liquido))} desde ${dma(ant.data)}</span>` : ""}</div></div>
          <b class="mov-val">${L.brl(h.liquido)}</b>
          <button class="fechar" data-acao="excluir" data-valor="${h.data}" aria-label="Excluir posição de ${dma(h.data)}">✕</button></div>`;
      }).join("")}</section>` : ""}`;
  },

  async mudanca(ev, ctx) {
    if (ev.target.id !== "inv-pdf" || !ev.target.files[0]) return;
    const arquivo = ev.target.files[0];
    lendo = true; ctx.redesenhar();
    try {
      const rel = lerRelatorioBB(await linhasDoPDF(new Uint8Array(await arquivo.arrayBuffer())));
      conferir(rel, ctx);
    } catch (e) {
      console.error(e);
      aviso(/fetch|import|module/i.test(e.message) ? "Sem conexão para ler o PDF. Tente de novo." : e.message);
    } finally { lendo = false; ctx.redesenhar(); }
  },

  async acao(a, alvo, ctx) {
    if (a === "manual") manual(ctx);
    if (a === "excluir") {
      const data = alvo.dataset.valor;
      if (await confirmar({ titulo: "Excluir posição", texto: `Apagar a posição de <b>${dma(data)}</b>?`, botao: "Excluir", perigo: true })) {
        await ctx.api.excluirPosicao(data);
        aviso("Posição excluída.");
        await this.carregar(ctx); ctx.redesenhar();
      }
    }
  },
  limpar() { dados = null; },
};

async function gravar(ctx, data, inicio, ativos, existe) {
  if (existe && !(await confirmar({ titulo: "Substituir posição",
    texto: `Já existe uma posição em <b>${dma(data)}</b>. Trocar pela nova?`, botao: "Substituir" }))) return false;
  await ctx.api.salvarPosicao(data, inicio, ativos);
  aviso("Posição gravada.");
  dados = null; await ctx.recarregar();
  return true;
}

/** Mostra o que foi lido do PDF antes de gravar. */
function conferir(rel, ctx) {
  const total = (k) => rel.ativos.reduce((s, a) => s + a[k], 0);
  const existe = dados?.posicoes?.some((p) => p.data === rel.data);
  abrirFolha({
    titulo: "Conferir relatório",
    html: `<p class="texto-folha">Período de <b>${dma(rel.inicio)}</b> a <b>${dma(rel.data)}</b>.</p>
      ${rel.ativos.map((a) => `<div class="cartao linha"><div class="mov-txt">
          <div class="mov-desc"><b>${esc(a.ativo)}</b></div>
          <div class="mov-meta"><span>bruto ${L.brl(a.bruto_centavos)}</span><span>aplicou ${L.brl(a.entradas_centavos)}</span>
            ${a.saidas_centavos ? `<span>resgatou ${L.brl(a.saidas_centavos)}</span>` : ""}<span>IR/IOF ${L.brl(a.ir_centavos)}</span></div></div>
        <b class="mov-val">${L.brl(a.liquido_centavos)}</b></div>`).join("")}
      <p class="texto-folha">Total líquido: <b>${L.brl(total("liquido_centavos"))}</b> · rendeu
        <b>${L.brl(total("bruto_centavos") - total("bruto_inicio_centavos") - total("entradas_centavos") + total("saidas_centavos"))}</b> no período.</p>
      <button class="salvar" data-acao="gravar">Gravar posição</button>`,
    acao: async (a, alvo) => {
      if (a !== "gravar") return;
      alvo.disabled = true;
      fecharFolha(true);
      await gravar(ctx, rel.data, rel.inicio, rel.ativos, existe);
    },
  });
}

/** Saldo informado à mão: um campo por aplicação (as da última posição) e uma linha para outra. */
function manual(ctx) {
  const r = dados?.posicoes ? L.resumoInvestimentos(dados.posicoes) : null;
  const ativos = r ? r.ativos.map((a) => a.ativo) : [];
  const campos = (nome, i) => `<div class="campo"><label for="m-b${i}">${nome ? esc(nome) : "Outra aplicação"}</label>
      ${nome ? `<input type="hidden" id="m-n${i}" value="${esc(nome)}">`
        : `<input id="m-n${i}" type="text" placeholder="Nome (ex.: CDB BB)">`}
      <div class="linha2" style="grid-template-columns:1fr 1fr">
        <input id="m-b${i}" type="text" inputmode="decimal" placeholder="Saldo bruto (R$)">
        <input id="m-l${i}" type="text" inputmode="decimal" placeholder="Líquido (opcional)">
      </div></div>`;
  abrirFolha({
    titulo: "Informar saldo",
    html: `<p class="texto-folha">Copie do app do banco o saldo de cada aplicação. Se não souber o líquido, deixe em branco.</p>
      <div class="campo"><label for="m-data">Posição do dia</label><input id="m-data" type="date" value="${L.hojeISO()}"></div>
      ${[...ativos, ""].map(campos).join("")}
      <p class="erro" id="m-erro"></p>
      <button class="salvar" data-acao="gravar">Gravar posição</button>`,
    acao: async (a, alvo) => {
      if (a !== "gravar") return;
      const erro = document.getElementById("m-erro");
      const data = document.getElementById("m-data").value;
      const linhas = [];
      for (let i = 0; i <= ativos.length; i++) {
        const nome = document.getElementById(`m-n${i}`).value.trim();
        const tb = document.getElementById(`m-b${i}`).value.trim(), tl = document.getElementById(`m-l${i}`).value.trim();
        if (!tb && !tl) continue;
        const bruto = L.centavosDeTexto(tb || tl), liquido = L.centavosDeTexto(tl || tb);
        if (!nome) { erro.textContent = "Dê um nome à outra aplicação."; return; }
        if (Number.isNaN(bruto) || Number.isNaN(liquido)) { erro.textContent = `Valor inválido em ${nome}.`; return; }
        linhas.push({ ativo: nome, bruto_centavos: bruto, liquido_centavos: liquido, ir_centavos: bruto - liquido });
      }
      if (!data || !linhas.length) { erro.textContent = "Informe a data e pelo menos um saldo."; return; }
      alvo.disabled = true;
      fecharFolha(true);
      await gravar(ctx, data, null, linhas, dados?.posicoes?.some((p) => p.data === data));
    },
  });
}

