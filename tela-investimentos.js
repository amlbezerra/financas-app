// Investimentos: posição lida do relatório do BB (PDF) ou informada à mão, e as aplicações/resgates da conta.
import * as L from "./logica.js";
import { lerRelatorioInvestimentos, linhasDoPDF } from "./leitura.js";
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
    const rendeu = (a) => a.bruto_inicio_centavos != null
      ? a.bruto_centavos - a.bruto_inicio_centavos - (a.entradas_centavos || 0) + (a.saidas_centavos || 0) : null;
    const topo = r ? `
      <div class="hero">
        <div class="hero-rotulo">Investido (líquido)</div>
        <div class="hero-valor">${L.brl(r.liquido)}</div>
        <div class="hero-sub">${r.instituicoes.map((g) => `${esc(g.instituicao)} ${L.brl(g.liquido)}`).join(" · ")}</div>
        <div class="hero-grade">
          <div><span>Bruto</span><b>${L.brl(r.bruto)}</b></div>
          <div><span>IR/IOF previsto</span><b>${L.brl(r.bruto - r.liquido)}</b></div>
          ${r.rendimento != null ? `<div><span>Rendeu*</span><b>${L.brl(r.rendimento)}</b></div>` : ""}
        </div>
        ${r.rendimento != null ? `<div class="hero-sub">* nas aplicações em que o relatório mostra o valor aplicado ou o saldo do início</div>` : ""}
      </div>`
      : `<div class="hero"><div class="hero-rotulo">Investimentos</div>
         <div class="hero-sub">Leia o relatório de investimentos (PDF) do BB ou do Nubank, ou informe o saldo à mão.</div></div>`;

    const guardado = -dados.movimentos.reduce((s, m) => s + m.valor_centavos, 0);
    return `${topo}
      <label class="arquivo">
        <input type="file" id="inv-pdf" accept=".pdf,application/pdf" ${lendo ? "disabled" : ""}>
        <span class="arquivo-ico" aria-hidden="true">📄</span>
        <span><b>${lendo ? "Lendo o relatório…" : "Ler relatório em PDF"}</b>
          <small>BB: Investimentos › Relatório do portfólio · Nubank: Investimentos › Extrato de custódia</small></span>
      </label>
      <button class="mais" data-acao="manual">✏️ Informar saldo à mão</button>

      ${r ? r.instituicoes.map((g) => `<section><h2>${esc(g.instituicao)} <small class="sub">posição de ${dma(g.data)}</small></h2>
        ${g.ativos.map((a) => `<div class="cartao linha">
          <span class="ico" style="background:#23463C1A">📈</span>
          <div class="mov-txt"><div class="mov-desc"><b>${esc(L.nomeDoAtivo(a.ativo))}</b></div>
            <div class="mov-meta"><span>bruto ${L.brl(a.bruto_centavos)}</span>${rendeu(a) != null
              ? `<span>rendeu ${L.brl(rendeu(a))}</span>` : ""}</div></div>
          <b class="mov-val">${L.brl(a.liquido_centavos)}</b></div>`).join("")}</section>`).join("") : ""}

      <section><h2>Aplicações e resgates em ${dados.ano}</h2>
        ${dados.movimentos.length ? `<p class="sub">Saíram da conta para investir, em termos líquidos: <b>${L.brl(guardado)}</b></p>
          ${listaPorDia(dados.movimentos, { categorias: ctx.estado.categorias, contas: ctx.estado.contasMap })}`
          : `<p class="vazio">Nenhuma aplicação na conta este ano. Quando o extrato trouxer uma aplicação (Tesouro, CDB,
            poupança, Rende Fácil…), ela entra sozinha na categoria <b>Investimento</b>.</p>`}
      </section>

      ${r && r.historico.length ? `<section><h2>Relatórios lidos</h2>${r.historico.map((h, i) => {
        const ant = r.historico.slice(i + 1).find((x) => x.instituicao === h.instituicao);
        return `<div class="cartao linha"><div class="mov-txt"><div class="mov-desc"><b>${esc(h.instituicao)} · ${dma(h.data)}</b></div>
            <div class="mov-meta"><span>bruto ${L.brl(h.bruto)}</span>${ant ? `<span>${h.liquido >= ant.liquido ? "+" : "−"}${L.brl(Math.abs(h.liquido - ant.liquido))} desde ${dma(ant.data)}</span>` : ""}</div></div>
          <b class="mov-val">${L.brl(h.liquido)}</b>
          <button class="fechar" data-acao="excluir" data-valor="${h.data}" data-inst="${esc(h.instituicao)}" aria-label="Excluir posição de ${dma(h.data)}">✕</button></div>`;
      }).join("")}</section>` : ""}`;
  },

  async mudanca(ev, ctx) {
    if (ev.target.id !== "inv-pdf" || !ev.target.files[0]) return;
    const arquivo = ev.target.files[0];
    lendo = true; ctx.redesenhar();
    try {
      const rel = lerRelatorioInvestimentos(await linhasDoPDF(new Uint8Array(await arquivo.arrayBuffer())));
      conferir(rel, ctx);
    } catch (e) {
      console.error(e);
      aviso(/fetch|import|module/i.test(e.message) ? "Sem conexão para ler o PDF. Tente de novo." : e.message);
    } finally { lendo = false; ctx.redesenhar(); }
  },

  async acao(a, alvo, ctx) {
    if (a === "manual") manual(ctx);
    if (a === "excluir") {
      const data = alvo.dataset.valor, inst = alvo.dataset.inst;
      if (await confirmar({ titulo: "Excluir posição", texto: `Apagar a posição do <b>${esc(inst)}</b> de <b>${dma(data)}</b>?`, botao: "Excluir", perigo: true })) {
        await ctx.api.excluirPosicao(inst, data);
        aviso("Posição excluída.");
        await this.carregar(ctx); ctx.redesenhar();
      }
    }
  },
  limpar() { dados = null; },
};

async function gravar(ctx, instituicao, data, inicio, ativos, existe) {
  if (existe && !(await confirmar({ titulo: "Substituir posição",
    texto: `Já existe uma posição do <b>${esc(instituicao)}</b> em <b>${dma(data)}</b>. Trocar pela nova?`, botao: "Substituir" }))) return false;
  await ctx.api.salvarPosicao(instituicao, data, inicio, ativos);
  aviso("Posição gravada.");
  dados = null; await ctx.recarregar();
  return true;
}
const existeEm = (inst, data) => dados?.posicoes?.some((p) => p.data === data && L.instituicaoDe(p.ativo) === inst);

/** Mostra o que foi lido do PDF antes de gravar. */
function conferir(rel, ctx) {
  const total = (k) => rel.ativos.reduce((s, a) => s + (a[k] || 0), 0);
  const existe = existeEm(rel.instituicao, rel.data);
  abrirFolha({
    titulo: "Conferir relatório",
    html: `<p class="texto-folha"><b>${esc(rel.instituicao)}</b> · ${rel.inicio ? `período de <b>${dma(rel.inicio)}</b> a <b>${dma(rel.data)}</b>` : `posição de <b>${dma(rel.data)}</b>`}.</p>
      ${rel.ativos.map((a) => `<div class="cartao linha"><div class="mov-txt">
          <div class="mov-desc"><b>${esc(a.ativo)}</b></div>
          <div class="mov-meta"><span>bruto ${L.brl(a.bruto_centavos)}</span>${a.entradas_centavos ? `<span>aplicou ${L.brl(a.entradas_centavos)}</span>` : ""}
            ${a.saidas_centavos ? `<span>resgatou ${L.brl(a.saidas_centavos)}</span>` : ""}<span>IR/IOF ${L.brl(a.ir_centavos)}</span></div></div>
        <b class="mov-val">${L.brl(a.liquido_centavos)}</b></div>`).join("")}
      <p class="texto-folha">Total líquido: <b>${L.brl(total("liquido_centavos"))}</b>${rel.inicio ? ` · rendeu
        <b>${L.brl(total("bruto_centavos") - total("bruto_inicio_centavos") - total("entradas_centavos") + total("saidas_centavos"))}</b> no período` : ""}.</p>
      <button class="salvar" data-acao="gravar">Gravar posição</button>`,
    acao: async (a, alvo) => {
      if (a !== "gravar") return;
      alvo.disabled = true;
      fecharFolha(true);
      await gravar(ctx, rel.instituicao, rel.data, rel.inicio, rel.ativos, existe);
    },
  });
}

/** Saldo informado à mão: um campo por aplicação atual (de cada instituição) e uma linha para outra. */
function manual(ctx) {
  const r = dados?.posicoes ? L.resumoInvestimentos(dados.posicoes) : null;
  const ativos = r ? r.instituicoes.flatMap((g) => g.ativos.map((a) => ({ inst: g.instituicao, nome: L.nomeDoAtivo(a.ativo) }))) : [];
  const insts = [...new Set(ativos.map((a) => a.inst))];
  const valores = (i) => `<div class="linha2" style="grid-template-columns:1fr 1fr">
        <input id="m-b${i}" type="text" inputmode="decimal" placeholder="Saldo bruto (R$)">
        <input id="m-l${i}" type="text" inputmode="decimal" placeholder="Líquido (opcional)"></div>`;
  const n = ativos.length;
  abrirFolha({
    titulo: "Informar saldo",
    html: `<p class="texto-folha">Copie do app do banco o saldo de cada aplicação que mudou. Se não souber o líquido, deixe em branco.</p>
      <div class="campo"><label for="m-data">Posição do dia</label><input id="m-data" type="date" value="${L.hojeISO()}"></div>
      ${ativos.map((a, i) => `<div class="campo"><label for="m-b${i}">${esc(a.inst)} · ${esc(a.nome)}</label>${valores(i)}</div>`).join("")}
      <div class="campo"><label for="m-n${n}">Outra aplicação</label>
        <div class="linha2" style="grid-template-columns:1fr 1fr">
          <input id="m-i${n}" type="text" list="m-insts" placeholder="Banco (ex.: Nubank)">
          <input id="m-n${n}" type="text" placeholder="Nome (ex.: CDB)"></div>
        <datalist id="m-insts">${insts.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
        ${valores(n)}</div>
      <p class="texto-folha"><small>O que ficar em branco continua com o último saldo. Para tirar uma aplicação, informe 0.</small></p>
      <p class="erro" id="m-erro"></p>
      <button class="salvar" data-acao="gravar">Gravar posição</button>`,
    acao: async (a, alvo) => {
      if (a !== "gravar") return;
      const erro = document.getElementById("m-erro");
      const data = document.getElementById("m-data").value;
      const porInst = new Map();
      for (let i = 0; i <= n; i++) {
        const inst = i < n ? ativos[i].inst : document.getElementById(`m-i${i}`).value.trim();
        const nome = i < n ? ativos[i].nome : document.getElementById(`m-n${i}`).value.trim();
        const tb = document.getElementById(`m-b${i}`).value.trim(), tl = document.getElementById(`m-l${i}`).value.trim();
        if (!tb && !tl) continue;
        const bruto = L.centavosDeTexto(tb || tl), liquido = L.centavosDeTexto(tl || tb);
        if (!inst || !nome) { erro.textContent = "Dê o banco e o nome da outra aplicação."; return; }
        if (Number.isNaN(bruto) || Number.isNaN(liquido)) { erro.textContent = `Valor inválido em ${nome}.`; return; }
        if (!porInst.has(inst)) porInst.set(inst, []);
        porInst.get(inst).push({ ativo: nome, bruto_centavos: bruto, liquido_centavos: liquido, ir_centavos: bruto - liquido });
      }
      if (!data || !porInst.size) { erro.textContent = "Informe a data e pelo menos um saldo."; return; }
      // aplicações do mesmo banco deixadas em branco ficam com o último saldo; zeradas saem
      for (const [inst, linhas] of porInst) {
        const g = r?.instituicoes.find((x) => x.instituicao === inst);
        for (const p of g?.ativos ?? []) {
          if (!linhas.some((l) => l.ativo === L.nomeDoAtivo(p.ativo))) {
            linhas.push({ ativo: L.nomeDoAtivo(p.ativo), bruto_centavos: p.bruto_centavos, liquido_centavos: p.liquido_centavos,
              ir_centavos: p.ir_centavos, bruto_inicio_centavos: p.bruto_inicio_centavos, entradas_centavos: p.entradas_centavos,
              saidas_centavos: p.saidas_centavos });
          }
        }
        porInst.set(inst, linhas.filter((l) => l.bruto_centavos !== 0 || l.liquido_centavos !== 0));
      }
      alvo.disabled = true;
      fecharFolha(true);
      for (const [inst, linhas] of porInst) await gravar(ctx, inst, data, null, linhas, existeEm(inst, data));
    },
  });
}
