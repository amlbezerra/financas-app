// Meus gastos: colunas por categoria no período e lista que abre com os lançamentos.
import * as L from "./logica.js";
import { abrirFolha, aviso, esc, fecharFolha, icone } from "./ui.js";

const f = { periodo: 2, de: null, ate: null, tipo: "gastos", contas: new Set() };
let dados = null;

function periodos(diaInicio) {
  const atual = L.periodoDe(L.hojeISO(), diaInicio);
  const lista = [atual];
  for (let i = 0; i < 2; i++) lista.unshift(L.periodoDe(L.somarDias(lista[0][0], -1), diaInicio));
  return lista;
}

function intervalo(ctx) {
  if (f.periodo === "outro") return [f.de, f.ate];
  return periodos(ctx.estado.diaInicio)[f.periodo];
}

export default {
  id: "gastos",
  titulo: "Meus gastos",
  comBotaoLancar: true,
  botaoTopo: `<button class="topo-botao" data-acao="config-periodo" aria-label="Quando o mês começa">📅</button>`,

  async carregar(ctx) {
    const [ini, fim] = intervalo(ctx);
    const chave = `${ini}|${fim}`;
    if (dados?.chave !== chave) { dados = null; ctx.redesenhar(); }
    const lancamentos = await ctx.api.lancamentosPeriodo(ini, fim);
    dados = { chave, lancamentos };
  },

  desenhar(ctx) {
    const lista = periodos(ctx.estado.diaInicio);
    const opcoes = lista.map((p, i) => `<button class="seg" data-acao="periodo" data-valor="${i}"
      aria-pressed="${f.periodo === i}">${esc(L.rotuloPeriodo(p))}</button>`).join("")
      + `<button class="seg" data-acao="periodo" data-valor="outro" aria-pressed="${f.periodo === "outro"}">Outro</button>`;
    const [ini, fim] = intervalo(ctx);
    const contas = ctx.estado.contas;
    const topo = `
      <div class="segmentos rolavel">${opcoes}</div>
      ${f.periodo === "outro" ? `<div class="linha2 datas">
        <div class="campo"><label for="g-de">De</label><input id="g-de" type="date" value="${ini}"></div>
        <div class="campo"><label for="g-ate">Até</label><input id="g-ate" type="date" value="${fim}"></div></div>
        <button class="salvar pequeno ver" data-acao="aplicar-datas">Ver período</button>` : ""}
      <div class="filtros">
        <div class="tipo pequeno" role="group" aria-label="Tipo">
          <button data-acao="tipo" data-valor="gastos" aria-pressed="${f.tipo === "gastos"}">Gastos</button>
          <button data-acao="tipo" data-valor="receitas" aria-pressed="${f.tipo === "receitas"}">Receitas</button>
        </div>
        ${contas.length > 1 ? `<div class="chips uma-linha">
          <button class="chip" data-acao="conta-filtro" data-valor="todas" aria-pressed="${f.contas.size === 0}">Todas</button>
          ${contas.map((c) => `<button class="chip" data-acao="conta-filtro" data-valor="${c.id}"
            aria-pressed="${f.contas.has(c.id)}">${esc(c.nome)}</button>`).join("")}</div>` : ""}
      </div>`;
    if (!dados || dados.chave !== `${ini}|${fim}`) return topo + `<p class="vazio">Carregando…</p>`;

    const cats = ctx.estado.categorias;
    const base = dados.lancamentos.filter((l) => !cats.get(l.categoria_id)?.transferencia
      && (!f.contas.size || f.contas.has(l.conta_id)));
    // entrada numa categoria que tem gastos no período é devolução: abate o gasto (como no orçamento)
    const comGasto = new Set(base.filter((l) => l.valor_centavos < 0 && l.categoria_id != null).map((l) => l.categoria_id));
    const devolucao = (l) => l.valor_centavos > 0 && comGasto.has(l.categoria_id);
    const movs = base.filter((l) => f.tipo === "gastos" ? l.valor_centavos < 0 || devolucao(l)
      : l.valor_centavos > 0 && !devolucao(l));
    if (!movs.length) {
      return topo + `<p class="vazio">Nenhum${f.tipo === "gastos" ? " gasto" : "a receita"} neste período.</p>`;
    }
    const grupos = new Map();
    for (const l of movs) {
      const nome = cats.get(l.categoria_id)?.nome ?? "Sem categoria";
      const g = grupos.get(nome) ?? { nome, valor: 0, itens: [], devolvido: 0 };
      g.valor += f.tipo === "gastos" ? -l.valor_centavos : l.valor_centavos; g.itens.push(l);
      if (devolucao(l)) g.devolvido += l.valor_centavos;
      grupos.set(nome, g);
    }
    const resumo = [...grupos.values()].filter((g) => g.valor > 0).sort((a, b) => b.valor - a.valor);
    if (!resumo.length) return topo + `<p class="vazio">Nenhum${f.tipo === "gastos" ? " gasto" : "a receita"} neste período.</p>`;
    const total = resumo.reduce((s, g) => s + g.valor, 0);
    const maior = resumo[0].valor;

    const barras = resumo.map((g) => {
      const cor = L.corCategoria(g.nome);
      const altura = g.valor / maior * 150;
      const corpo = altura < 44
        ? `<div class="gbar-fino">${L.icone(g.nome)}</div><div class="gbar-linha" style="background:${cor}"></div>`
        : `<div class="gbar-col" style="height:${altura.toFixed(0)}px;background:${cor}"><span class="gbar-ico">${L.icone(g.nome)}</span></div>`;
      return `<div class="gbar" title="${esc(g.nome)}"><div class="gbar-val">${Math.round(g.valor / 100).toLocaleString("pt-BR")}</div>${corpo}</div>`;
    }).join("");

    const listas = resumo.map((g) => `
      <details class="gcat"><summary>
        ${icone(g.nome)}
        <span class="gcat-txt"><b>${esc(g.nome)}</b><small>${g.itens.length} lançamento${g.itens.length > 1 ? "s" : ""}${g.devolvido ? ` · devolução de ${L.brl(g.devolvido)}` : ""}</small></span>
        <span class="gcat-val"><b>${L.brl(g.valor)}</b><small>${(g.valor / total * 100).toFixed(1).replace(".", ",")}%</small></span>
        <span class="gcat-chev" aria-hidden="true">›</span>
      </summary><div class="gcat-lista">${g.itens.map((l) => {
        const meta = [l.data.slice(8, 10) + "/" + l.data.slice(5, 7), esc(ctx.estado.contasMap.get(l.conta_id)?.nome ?? "")];
        if (l.total_parcelas) meta.push(`parcela ${l.parcela}/${l.total_parcelas}`);
        if (l.status === "pendente") meta.push(`<span class="selo">a confirmar</span>`);
        if (devolucao(l)) meta.push(`<span class="selo">devolução</span>`);
        return `<button class="linha-toque" data-acao="mov" data-valor="${l.id}"><div class="mov sem-ico"><div class="mov-txt"><div class="mov-desc">${esc(l.descricao || g.nome)}</div>
          <div class="mov-meta">${meta.map((m) => `<span>${m}</span>`).join("")}</div></div>
          <span class="mov-val${devolucao(l) ? " pos" : ""}">${devolucao(l) ? "+ " : ""}${L.brl(Math.abs(l.valor_centavos))}</span></div></button>`;
      }).join("")}</div></details>`).join("");

    return topo + `
      <div class="gbarras">${barras}</div>
      <div class="gtotal"><span aria-hidden="true">📊</span>
        <div class="txt"><b>Total de ${f.tipo}</b><small>${movs.length} lançamento${movs.length > 1 ? "s" : ""}</small></div>
        <div class="val"><b>${L.brl(total)}</b><small>100%</small></div></div>
      <h2>${f.tipo === "gastos" ? "Gastos" : "Receitas"} por categoria</h2>
      ${listas}`;
  },

  acao(a, alvo, ctx) {
    const v = alvo.dataset.valor;
    if (a === "periodo") {
      if (v === "outro") {
        const [ini, fim] = intervalo(ctx);
        Object.assign(f, { periodo: "outro", de: ini, ate: fim });
        ctx.redesenhar();
      } else { f.periodo = Number(v); ctx.recarregar(); }
    }
    if (a === "aplicar-datas") {
      const de = document.getElementById("g-de").value, ate = document.getElementById("g-ate").value;
      if (!de || !ate || de > ate) { aviso("Escolha um intervalo válido."); return; }
      Object.assign(f, { de, ate });
      ctx.recarregar();
    }
    if (a === "tipo") { f.tipo = v; ctx.redesenhar(); }
    if (a === "conta-filtro") {
      if (v === "todas") f.contas.clear();
      else { const id = Number(v); f.contas.has(id) ? f.contas.delete(id) : f.contas.add(id); }
      ctx.redesenhar();
    }
    if (a === "config-periodo") configurarPeriodo(ctx);
  },
};

function configurarPeriodo(ctx) {
  let dia = ctx.estado.diaInicio;
  const html = () => `<p class="texto-folha">Use o dia em que o salário cai, por exemplo. As abas de período passam a seguir esse dia.</p>
    <div class="campo"><span class="rotulo">Meu mês começa no dia</span>
      <div class="passo largo"><button data-acao="menos" aria-label="Diminuir">−</button><output>${dia}</output>
        <button data-acao="mais" aria-label="Aumentar">+</button></div></div>
    <button class="salvar" data-acao="salvar">Salvar</button>`;
  abrirFolha({
    titulo: "Período", html: html(),
    acao: async (a, alvo, folha) => {
      if (a === "menos" || a === "mais") { dia = Math.min(28, Math.max(1, dia + (a === "mais" ? 1 : -1))); folha.redesenhar(html()); }
      if (a === "salvar") {
        alvo.disabled = true;
        await ctx.api.gravarAjuste("dia_inicio_mes", dia);
        ctx.estado.diaInicio = dia;
        f.periodo = 2;
        fecharFolha();
        ctx.recarregar();
      }
    },
  });
}
