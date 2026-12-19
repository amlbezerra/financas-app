// Início: saldo, entrou/saiu/sobrou, categorias, mês a mês, cartão e movimentações.
import * as L from "./logica.js";
import { esc, guardar, icone, lembrar, listaPorDia } from "./ui.js";

let dados = null, limite = 40;

export default {
  id: "inicio",
  comMes: true,
  comBotaoLancar: true,

  async carregar(ctx) {
    const mes = ctx.estado.mes;
    const cache = lembrar("inicio:" + mes);
    if (cache && (!dados || dados.mes !== mes)) { dados = cache; ctx.redesenhar(); }
    else if (dados?.mes !== mes) { dados = null; ctx.redesenhar(); }
    // Saldo até o fim do mês: só entra o que já veio do extrato (confirmado), inclusive compras
    // que o banco registrou com data de dia útil seguinte
    const fim = L.fimDoMes(mes);
    const [lancamentos, saldoFim, saldoIni, evolucao, futuras] = await Promise.all([
      ctx.api.lancamentosDoMes(mes), ctx.api.saldos(fim), ctx.api.saldos(L.fimDoMes(L.somarMeses(mes, -1))),
      ctx.api.evolucao(mes), ctx.api.faturasFuturas(mes)]);
    const invest = L.resumoInvestimentos(await ctx.api.posicoes().catch(() => null) ?? []);
    if (ctx.estado.mes !== mes) return;
    dados = { mes, lancamentos, saldoFim, saldoIni, evolucao, futuras,
              invest: invest && { liquido: invest.liquido, onde: invest.instituicoes.map((g) => g.instituicao).join(" e ") } };
    guardar("inicio:" + mes, dados);
  },

  desenhar(ctx) {
    if (!dados || dados.mes !== ctx.estado.mes) return `<p class="vazio">Carregando…</p>`;
    const d = dados;
    const r = L.resumoMes(d.lancamentos, ctx.estado.categorias);
    const soma = (lista) => lista.reduce((s, x) => s + Number(x.saldo_centavos), 0);
    // Começou + sobrou deveria dar o saldo; a diferença é o que já foi contado mas ainda não passou
    // pelo banco (lançamentos a confirmar, compras no cartão ainda não pagas)
    const esperado = soma(d.saldoIni) + r.resultado;
    const fora = esperado - soma(d.saldoFim);
    const topo = d.saldoFim.length
      ? `<div class="hero-rotulo">Saldo nas contas</div>
         <div class="hero-valor">${L.brl(soma(d.saldoFim))}</div>
         <div class="hero-sub">O mês começou com ${L.brl(soma(d.saldoIni))}</div>
         ${fora ? `<div class="hero-ajuste">${fora < 0 ? `${L.brl(-fora)} já contados ainda não passaram pelo banco (a confirmar ou no cartão).`
             : `${L.brl(fora)} entraram no banco sem estar nas contas do mês.`} Considerando isso, ficam <b>${L.brl(esperado)}</b>.</div>` : ""}`
      : `<div class="hero-rotulo">Resultado do mês</div>
         <div class="hero-valor">${L.brl(r.resultado)}</div>
         <div class="hero-sub">O saldo aparece depois de importar um extrato da conta</div>`;
    const chips = d.saldoFim.length > 1 ? `<div class="hero-contas">${d.saldoFim.map((s) =>
      `<span>${esc(s.nome)}: ${L.brl(Number(s.saldo_centavos))}</span>`).join("")}</div>` : "";
    const visiveis = d.lancamentos.slice(0, limite);
    const resto = d.lancamentos.length - visiveis.length;

    return `
      <div class="hero">${topo}
        <div class="hero-grade">
          <div><span>Entrou</span><b>${L.brl(r.receitas)}</b></div>
          <div><span>Saiu</span><b>${L.brl(r.despesas)}</b></div>
          <div><span>Sobrou</span><b class="${r.resultado < 0 ? "neg" : ""}">${L.brl(r.resultado)}</b></div>
        </div>${chips}
      </div>
      ${d.invest ? `<a class="cartao linha" href="#investimentos"><span class="ico" style="background:#23463C1A">📈</span>
        <div class="mov-txt"><div class="mov-desc"><b>Investimentos</b></div>
          <div class="mov-meta"><span>líquido · ${d.invest.onde}</span></div></div>
        <b class="mov-val">${L.brl(d.invest.liquido)}</b></a>` : ""}
      ${r.pendentes ? `<div class="aviso"><i></i>${r.pendentes} lançamento${r.pendentes > 1 ? "s" : ""}
        a confirmar quando o extrato chegar</div>` : ""}
      <section><h2>Para onde foi o dinheiro</h2>${categorias(r)}</section>
      <section><h2>Mês a mês</h2>${evolucao(d.evolucao, ctx.estado.mes)}</section>
      ${faturas(d.futuras)}
      <section><h2>Movimentações</h2>
        ${d.lancamentos.length ? listaPorDia(visiveis, { categorias: ctx.estado.categorias, contas: ctx.estado.contasMap })
          : `<p class="vazio">Nada por aqui ainda. Toque em <b>Lançar</b> para registrar um gasto.</p>`}
        ${resto > 0 ? `<button class="mais" data-acao="mais">Ver mais ${resto}</button>` : ""}
      </section>`;
  },

  acao(a, alvo, ctx) {
    if (a === "mais") { limite += 60; ctx.redesenhar(); }
    if (a === "ir-mes" && alvo.dataset.mes !== ctx.estado.mes) { limite = 40; ctx.trocarMes(alvo.dataset.mes); }
  },
  aoTrocarMes() { limite = 40; },
  limpar() { dados = null; },
};

function categorias(r) {
  if (!r.porCategoria.length) return `<p class="vazio">Nenhuma despesa neste mês.</p>`;
  const maior = r.porCategoria[0].valor;
  return r.porCategoria.map((c) => {
    const cor = L.corCategoria(c.nome);
    return `<div class="cat">${icone(c.nome)}
      <span class="cat-nome">${esc(c.nome)}</span>
      <span class="cat-val">${L.brl(c.valor)}</span>
      <span class="cat-barra"><i style="width:${(c.valor / maior * 100).toFixed(1)}%;background:${cor}"></i></span>
      <span class="cat-pct">${Math.round(c.valor / r.despesas * 100)}%</span></div>`;
  }).join("");
}

function evolucao(ev, mesAtual) {
  if (!ev.length) return `<p class="vazio">O gráfico aparece com os primeiros lançamentos.</p>`;
  const meses = [...ev].sort((a, b) => a.mes.localeCompare(b.mes));
  const maior = Math.max(...meses.flatMap((m) => [Number(m.receitas), Number(m.despesas)]), 1);
  const altura = (v) => `${Math.max(Number(v) / maior * 100, 1.5).toFixed(1)}%`;
  return `<div class="barras">${meses.map((m) => `
      <button class="barra-mes" data-acao="ir-mes" data-mes="${esc(m.mes)}" aria-current="${m.mes === mesAtual}"
        aria-label="${esc(L.nomeMes(m.mes))}: entrou ${L.brl(Number(m.receitas))}, saiu ${L.brl(Number(m.despesas))}">
        <span class="barra-par"><i style="height:${altura(m.receitas)};background:var(--entrada)"></i>
          <i style="height:${altura(m.despesas)};background:var(--saida)"></i></span>
        <span>${esc(L.nomeMes(m.mes, true).split("/")[0])}</span>
      </button>`).join("")}</div>
    <div class="legenda"><span><i style="background:var(--entrada)"></i>Entrou</span>
      <span><i style="background:var(--saida)"></i>Saiu</span></div>`;
}

function faturas(futuras) {
  if (!futuras.length) return "";
  const por = new Map();
  for (const f of futuras) por.set(f.fatura, (por.get(f.fatura) ?? 0) - f.valor_centavos);
  return `<section><h2>Já comprometido no cartão</h2><div class="faturas">${[...por]
    .sort(([a], [b]) => a.localeCompare(b)).slice(0, 6).map(([fat, v]) =>
      `<div class="fatura"><span>Fatura de ${esc(L.nomeMes(fat, true))}</span><b>${L.brl(v)}</b></div>`).join("")}
    </div></section>`;
}
