// Orçamento: receitas e despesas previstas x realizadas, sobra do mês e acumulado do ano.
import * as L from "./logica.js";
import { abrirFolha, aviso, chipsCategorias, confirmar, esc, fecharFolha, icone } from "./ui.js";

let dados = null, semeado = false;

const paraCampo = (c) => (c ? (c / 100).toFixed(2).replace(".", ",") : "");
const NOME_AUTO = { cartao: "Cartão de crédito", outros: "Outras despesas" };
const nomeDe = (it) => NOME_AUTO[it.papel] ?? it.nome;
const COR = { pago: "#2F7D5B", ok: "#2F7D5B", acima: "#B23A3A", atrasada: "#B23A3A", vence: "#C08A1E" };
const comSinal = (c) => L.brl(c, { sinal: true });

export default {
  id: "orcamento",
  comMes: true,
  mesesAFrente: 12,
  comBotaoLancar: true,

  async carregar(ctx) {
    const mes = ctx.estado.mes;
    if (dados?.mes !== mes) { dados = null; ctx.redesenhar(); }
    let itens = await ctx.api.itensOrcamento();
    if (!semeado) {
      const criouDespesas = await ctx.api.semearOrcamento();
      if (criouDespesas) itens = await ctx.api.itensOrcamento();
      const criouReceitas = await ctx.api.semearReceitas(itens);
      if (criouReceitas) itens = await ctx.api.itensOrcamento();
      if (criouReceitas !== null && await ctx.api.semearInvestimento()) {
        itens = await ctx.api.itensOrcamento();
        await ctx.recarregarCadastros();
      }
      if (criouDespesas || criouReceitas) {
        aviso("Criei os itens sugeridos. Toque em cada um para preencher o previsto.");
        await ctx.recarregarCadastros();
      }
      semeado = true;
    }
    const ano = mes.slice(0, 4);
    const passado = mes < L.mesDe(L.hojeISO());
    const [ajustes, lancamentos, evolucao, ajustesAno, saldosAnt, saldosFim] = await Promise.all([
      ctx.api.ajustesOrcamento(mes), ctx.api.lancamentosDoMes(mes),
      ctx.api.evolucao(mes, 12), ctx.api.ajustesOrcamentoPeriodo(`${Number(ano) - 1}-01`, `${Number(ano) + 1}-12`),
      ctx.api.saldos(L.fimDoMes(L.somarMeses(mes, -1))),
      passado ? ctx.api.saldos(L.fimDoMes(mes)) : Promise.resolve([])]);
    if (ctx.estado.mes !== mes) return;
    dados = {
      mes, semReceitas: itens.length > 0 && !("tipo" in itens[0]),
      // saldo das contas no fim do mês anterior (o que "veio" para este mês)
      saldoAnterior: saldosAnt.length ? saldosAnt.reduce((s, x) => s + Number(x.saldo_centavos), 0) : null,
      // mês fechado: o saldo real do banco no último dia (é o que "vem" para o mês seguinte)
      saldoFinal: saldosFim.length ? saldosFim.reduce((s, x) => s + Number(x.saldo_centavos), 0) : null,
      ...L.execucaoOrcamento(itens, ajustes, lancamentos, ctx.estado.categorias, ctx.estado.contas, mes, L.hojeISO()),
      acumulado: L.acumuladoAno(evolucao, itens, ajustesAno, mes),
      comAjuste: new Set([...ajustesAno.values()].flatMap((m) => [...m.entries()].filter(([, v]) => v > 0).map(([id]) => id))),
    };
  },

  desenhar(ctx) {
    if (!dados || dados.mes !== ctx.estado.mes) return `<p class="vazio">Carregando…</p>`;
    // Zerado neste mês mas previsto em outro: não é deste mês, então não aparece.
    // Item que nunca teve previsão continua aparecendo, para lembrar de preencher.
    const visivel = (i) => !(i.previsto === 0 && i.executado === 0 && (i.previstoPadrao > 0 || dados.comAjuste.has(i.id)));
    const desp = dados.itens.filter(visivel), rec = dados.receitas.filter(visivel);
    const pode = ctx.estado.mes <= L.mesDe(L.hojeISO());
    const soma = (lista, campo) => lista.reduce((s, i) => s + i[campo], 0);
    const prevRec = soma(rec, "previsto"), prevDesp = soma(desp, "previsto");
    const sobraPrevista = prevRec - prevDesp;
    const sobraReal = dados.real.receitas - dados.real.despesas;
    const mesAtual = ctx.estado.mes === L.mesDe(L.hojeISO());

    const ant = dados.saldoAnterior;
    const nomeAnt = L.nomeMes(L.somarMeses(ctx.estado.mes, -1)).split(" de ")[0];
    const passado = ctx.estado.mes < L.mesDe(L.hojeISO());
    // Projeção parte do que já aconteceu: o que falta entrar e o que falta sair, item a item
    const aReceber = rec.reduce((s, i) => s + Math.max(i.previsto - i.executado, 0), 0);
    const porSair = desp.reduce((s, i) => s + Math.max(i.previsto - i.executado, 0), 0);
    const agora = (ant ?? 0) + sobraReal;                 // disponível (ou resultado, sem saldo)
    const temPlano = prevRec > 0 || prevDesp > 0;
    const fechado = passado && dados.saldoFinal != null ? dados.saldoFinal : agora;
    const valor = passado ? fechado : !temPlano ? agora : agora + aReceber - porSair;
    const rotulo = passado ? (ant != null ? "Terminou o mês com" : "Resultado do mês")
      : !temPlano ? (ant != null ? "Disponível agora" : "Sobra até agora")
      : ant != null ? "Deve terminar o mês com" : "Deve sobrar no mês";
    const sub = passado || !temPlano
      ? (prevRec ? "" : "Cadastre as receitas previstas para ver como o mês deve terminar")
      : `${ant != null ? "Disponível agora" : "Resultado até agora"} ${L.brl(agora)} + a receber ${L.brl(aReceber)} − ainda por sair ${L.brl(porSair)}`;
    const celula = (r, v, neg = false) => `<div><span>${r}</span><b class="${neg ? "neg" : ""}">${v}</b></div>`;
    const grade = ant != null
      ? `<div class="hero-grade quatro">
          ${celula(`Veio de ${nomeAnt}`, L.brl(ant), ant < 0)}
          ${celula("Entrou", L.brl(dados.real.receitas))}
          ${celula("Saiu", L.brl(dados.real.despesas))}
          ${celula(passado ? "Terminou com" : "Disponível agora", L.brl(passado ? fechado : agora), (passado ? fechado : agora) < 0)}
          ${celula("Resultado do mês", comSinal(sobraReal), sobraReal < 0)}
        </div>`
      : `<div class="hero-grade">
          ${celula("Entrou", L.brl(dados.real.receitas))}
          ${celula("Saiu", L.brl(dados.real.despesas))}
          ${celula(passado ? "Sobrou" : "Sobra até agora", comSinal(sobraReal), sobraReal < 0)}
        </div>`;
    const plano = temPlano && !passado ? `<div class="hero-plano">Pelo orçamento: receitas ${L.brl(prevRec)} − despesas ${L.brl(prevDesp)} = <b>${comSinal(sobraPrevista)}</b> no mês</div>` : "";

    return `
      <div class="hero sobra">
        <div class="hero-rotulo">${rotulo}</div>
        <div class="hero-valor ${valor < 0 ? "neg" : ""}">${ant == null ? comSinal(valor) : L.brl(valor)}</div>
        ${sub ? `<div class="hero-sub">${sub}</div>` : ""}
        ${grade}
        ${plano}
      </div>
      ${dados.semReceitas ? `<div class="aviso"><i></i>Para prever receitas, rode no Supabase o comando que te passei</div>` : ""}

      <section><h2>Receitas</h2>
        ${!rec.length && !dados.outrasReceitas ? `<p class="vazio">Nenhuma receita prevista.</p>` : ""}
        <div class="orc-lista">${rec.map((it) => linhaItem(it, ctx, pode)).join("")}
          ${dados.outrasReceitas ? `<div class="orc-item"><div class="orc-toque estatico">${icone("Sem categoria", { positivo: true })}
            <span class="orc-meio"><span class="orc-linha"><span class="orc-nome">Outras entradas</span></span>
              <span class="orc-valores">${L.brl(dados.outrasReceitas)}</span>
              <span class="orc-det">Entradas sem item de receita, como Pix recebido ou reembolso</span></span></div></div>` : ""}
        </div>
        ${dados.semReceitas ? "" : `<button class="mais" data-acao="novo-item" data-tipo="receita">+ Adicionar receita</button>`}
      </section>

      <section><h2>Despesas</h2>${blocoDespesas(desp, ctx, pode)}</section>

      ${blocoAcumulado(dados.acumulado, ctx.estado.mes)}`;
  },

  acao(a, alvo, ctx) {
    const todos = [...(dados?.itens ?? []), ...(dados?.receitas ?? [])];
    const item = todos.find((i) => i.id === Number(alvo.dataset.valor));
    if (a === "pagar" && item) pagar(item, ctx);
    if (a === "item" && item) editar(item, ctx);
    if (a === "novo-item") editar(null, ctx, alvo.dataset.tipo === "receita" ? "receita" : "despesa");
  },
  limpar() { dados = null; semeado = false; },
};

function linhaItem(it, ctx, pode) {
  const receita = L.ehReceita(it);
  const barra = !receita && (it.variavel || (it.previsto && it.executado > it.previsto)) && it.previsto
    ? `<div class="orc-barra fina"><i style="width:${Math.min(it.executado / it.previsto * 100, 100).toFixed(1)}%;background:${COR[it.classe] ?? "#B9C2B6"}"></i></div>` : "";
  const nota = it.papel === "cartao" ? `Compras sem item próprio · fatura ${L.brl(dados.faturaTotal)}`
    : it.papel === "outros" ? "Gastos da conta sem item próprio" : "";
  const detalhe = [it.detalhe, nota, it.ajustadoNoMes ? "previsto só deste mês" : ""].filter(Boolean).join(" · ");
  const botao = it.papel === "normal" && (receita || !it.variavel) && it.executado === 0 && it.previsto > 0 && pode;
  const nomeIcone = it.papel === "cartao" ? "Cartão" : it.papel === "outros" ? "Sem categoria"
    : ctx.estado.categorias.get(it.categoria_id)?.nome ?? it.nome;
  return `<div class="orc-item">
    <button class="orc-toque" data-acao="item" data-valor="${it.id}">
      ${icone(nomeIcone, { positivo: receita })}
      <span class="orc-meio">
        <span class="orc-linha"><span class="orc-nome">${esc(nomeDe(it))}</span>
          <span class="pilula ${it.classe}">${esc(it.rotulo)}</span></span>
        <span class="orc-valores">${L.brl(it.executado)} <small>de ${L.brl(it.previsto)}</small></span>
        ${barra}
        ${detalhe ? `<span class="orc-det ${/acima|a menos/.test(it.detalhe) ? "txt-saida" : ""}">${esc(detalhe)}</span>` : ""}
      </span>
    </button>
    ${botao ? `<button class="pagar" data-acao="pagar" data-valor="${it.id}">${receita ? "Receber" : "Pagar"}</button>` : ""}
  </div>`;
}

function blocoDespesas(its, ctx, pode) {
  if (!its.length) {
    return `<p class="vazio">Nenhuma despesa prevista.</p>
      <button class="mais" data-acao="novo-item" data-tipo="despesa">+ Adicionar despesa</button>`;
  }
  const previsto = its.reduce((s, i) => s + i.previsto, 0);
  const executado = its.reduce((s, i) => s + i.executado, 0);
  const fixas = its.filter((i) => !i.variavel);
  const pagas = fixas.filter((i) => i.executado > 0).length;
  const falta = its.reduce((s, i) => s + Math.max(i.previsto - i.executado, 0), 0);
  const acima = its.reduce((s, i) => s + (i.previsto ? Math.max(i.executado - i.previsto, 0) : 0), 0);
  const pct = previsto ? Math.min(executado / previsto * 100, 100) : 0;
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
    <div class="orc-lista">${its.map((it) => linhaItem(it, ctx, pode)).join("")}</div>
    <button class="mais" data-acao="novo-item" data-tipo="despesa">+ Adicionar despesa</button>`;
}

function blocoAcumulado(ac, mes) {
  if (!ac.linhas.length) return "";
  const ano = mes.slice(0, 4);
  const desde = ac.linhas[0].mes;
  const temPrev = ac.linhas.some((l) => l.temPrevisao);
  const maior = Math.max(...ac.linhas.flatMap((l) => [Math.abs(l.real), temPrev ? Math.abs(l.previsto) : 0]), 1);
  const larg = (v) => `${Math.max(Math.abs(v) / maior * 100, 1).toFixed(1)}%`;
  const dif = ac.real - ac.previsto;
  return `<section><h2>Acumulado em ${ano}</h2>
    <p class="sub">${desde === `${ano}-01` ? "Desde janeiro" : `Desde ${L.nomeMes(desde).split(" de ")[0]}, quando começam os lançamentos`}</p>
    <div class="acum">
      <div class="acum-totais">
        <div><span>Sobrou de fato</span><b class="${ac.real < 0 ? "txt-saida" : "txt-entrada"}">${comSinal(ac.real)}</b></div>
        ${temPrev ? `<div><span>Previsto sobrar</span><b>${comSinal(ac.previsto)}</b></div>
          <div><span>${dif >= 0 ? "Melhor que o previsto" : "Abaixo do previsto"}</span><b class="${dif < 0 ? "txt-saida" : "txt-entrada"}">${comSinal(dif)}</b></div>` : ""}
      </div>
      ${ac.linhas.map((l) => `<div class="acum-mes${l.mes === mes ? " atual" : ""}">
        <span class="acum-nome">${esc(L.nomeMes(l.mes, true).split("/")[0])}</span>
        <span class="acum-barras">
          <i class="real ${l.real < 0 ? "neg" : ""}" style="width:${larg(l.real)}"></i>
          ${temPrev ? `<i class="prev" style="width:${larg(l.previsto)}"></i>` : ""}
        </span>
        <span class="acum-val ${l.real < 0 ? "txt-saida" : ""}">${comSinal(l.real)}</span>
      </div>`).join("")}
      ${temPrev ? `<div class="legenda"><span><i style="background:var(--entrada)"></i>Sobrou</span>
        <span><i style="background:#C9D1C7"></i>Previsto</span></div>` : ""}
    </div></section>`;
}

// ---------------------------------------------------------------- pagar / receber
async function pagar(item, ctx) {
  const receita = L.ehReceita(item);
  const cands = item.categoria_id != null
    ? (await ctx.api.possiveisPagamentos(ctx.estado.mes, item.previsto, ctx.estado.contas, receita)).slice(0, 5) : [];
  if (cands.length) {
    let escolhido = null;
    const html = () => `<p class="texto-folha">Encontrei no extrato ${cands.length > 1 ? "lançamentos parecidos" : "um lançamento parecido"}, ainda sem categoria. Se for este, ele passa a contar em <b>${esc(nomeDe(item))}</b>, sem criar lançamento repetido.</p>
      ${cands.map((l) => `<button class="opcao" data-acao="escolher" data-valor="${l.id}" aria-pressed="${escolhido === l.id}">
        <span class="radio"></span><span><b>${esc(l.descricao || "Sem descrição")}</b>
        <small>${L.brl(l.valor_centavos)} · ${l.data.slice(8, 10)}/${l.data.slice(5, 7)} · ${esc(ctx.estado.contasMap.get(l.conta_id)?.nome ?? "")}</small></span></button>`).join("")}
      <button class="salvar" data-acao="usar" ${escolhido ? "" : "disabled"}>É este</button>
      <button class="secundario" data-acao="novo">Não, registrar ${receita ? "um recebimento" : "um pagamento"} novo</button>`;
    abrirFolha({
      titulo: `Já ${receita ? "recebeu" : "pagou"} ${nomeDe(item)}?`, html: html(),
      acao: async (a, alvo, folha) => {
        if (a === "escolher") { escolhido = Number(alvo.dataset.valor); folha.redesenhar(html()); }
        if (a === "usar") {
          alvo.disabled = true;
          await ctx.api.definirCategoria(escolhido, item.categoria_id);
          fecharFolha();
          aviso(`${receita ? "Recebimento" : "Pagamento"} ligado a ${nomeDe(item)}.`);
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
  const receita = L.ehReceita(item);
  const hoje = L.hojeISO();
  const data = ctx.estado.mes === L.mesDe(hoje) ? hoje : `${ctx.estado.mes}-${String(item.dia || 1).padStart(2, "0")}`;
  ctx.abrirLancamento({ titulo: `${receita ? "Receber" : "Pagar"} ${nomeDe(item)}`, valor: item.previsto,
    categoriaId: item.categoria_id, descricao: nomeDe(item), data, soCorrente: true, tipo: receita ? "receita" : "despesa" });
}

// ---------------------------------------------------------------- editar item
function editar(item, ctx, tipoNovo = "despesa") {
  const novo = !item;
  const receita = item ? L.ehReceita(item) : tipoNovo === "receita";
  const normal = novo || item.papel === "normal";
  const mes = ctx.estado.mes;
  const e = { nome: item ? nomeDe(item) : "", categoria: item?.categoria_id ?? null, variavel: item?.variavel ?? false,
             emDiante: false };
  const nomeMesCurto = L.nomeMes(mes).split(" de ")[0];
  const html = () => `
    ${!novo ? `<div class="orc-info"><span class="pilula ${item.classe}">${esc(item.rotulo)}</span>
      <span>${L.brl(item.executado)} de ${L.brl(item.previsto)} em ${esc(L.nomeMes(mes))}</span></div>` : ""}
    ${!novo && item.papel === "normal" && (receita || !item.variavel) && item.executado === 0 && item.previsto > 0 && mes <= L.mesDe(L.hojeISO())
      ? `<button class="salvar claro" data-acao="pagar">${receita ? "Registrar recebimento" : "Registrar pagamento"}</button>` : ""}
    ${normal ? `<div class="campo"><label for="o-nome">Nome do item</label>
      <input id="o-nome" type="text" value="${esc(e.nome)}" placeholder="${receita ? "Ex.: Salário da Ana" : "Ex.: Escola"}"></div>` : ""}
    ${normal ? `<div class="campo"><span class="rotulo">Categoria</span>
        <div class="chips">${chipsCategorias(ctx.estado.categorias, e.categoria)}</div>
        <input id="o-cat-nova" type="text" placeholder="Nome da nova categoria" ${e.categoria === "nova" ? "" : "hidden"}
               aria-label="Nova categoria" class="espaco">
        ${receita ? `<small class="ajuda">As entradas com esta categoria contam como recebidas.</small>` : ""}</div>
      ${receita ? "" : `<label class="alternar"><input type="checkbox" id="o-var" ${e.variavel ? "checked" : ""}>
        <span><b>Gasto variável</b><small>Muda de um mês para o outro, como combustível</small></span></label>`}`
      : `<p class="texto-folha">${item.papel === "cartao" ? "Soma as compras do cartão que não têm item próprio."
          : "Soma os gastos da conta que não têm item próprio."}</p>`}
    <div class="linha2">
      <div class="campo"><label for="o-prev">Previsto em ${esc(nomeMesCurto)} (R$)</label>
        <input id="o-prev" type="text" inputmode="decimal" value="${paraCampo(item?.previsto)}" placeholder="0,00"></div>
      <div class="campo"><label for="o-dia">${receita ? "Cai dia" : "Vence dia"}</label>
        <input id="o-dia" type="text" inputmode="numeric" value="${item?.dia ?? ""}" placeholder="—" class="curto"></div>
    </div>
    <div class="campo"><div class="tipo pequeno largo" role="group" aria-label="Para quais meses">
      <button data-acao="alcance" data-valor="so" aria-pressed="${!e.emDiante}">Só em ${esc(nomeMesCurto)}</button>
      <button data-acao="alcance" data-valor="diante" aria-pressed="${e.emDiante}">De ${esc(nomeMesCurto)} em diante</button>
    </div>
    <small class="ajuda">${e.emDiante ? `Vale para ${esc(nomeMesCurto)} e os próximos meses. ` : `Os outros meses não mudam. `}Os meses anteriores nunca mudam.</small></div>
    <p class="erro" id="o-erro"></p>
    <button class="salvar" data-acao="salvar">${novo ? (receita ? "Adicionar receita" : "Adicionar despesa") : "Salvar"}</button>
    ${!novo ? `<button class="secundario perigo-txt" data-acao="remover">Remover item</button>` : ""}`;

  abrirFolha({
    titulo: novo ? (receita ? "Nova receita" : "Nova despesa") : nomeDe(item), html: html(),
    acao: async (a, alvo, folha) => {
      const guardarCampos = () => {
        e.nome = document.getElementById("o-nome")?.value ?? e.nome;
        e.variavel = document.getElementById("o-var")?.checked ?? e.variavel;
        e.prev = document.getElementById("o-prev").value; e.dia = document.getElementById("o-dia").value;
        e.catNova = document.getElementById("o-cat-nova")?.value;
      };
      const devolverCampos = () => {
        document.getElementById("o-prev").value = e.prev ?? ""; document.getElementById("o-dia").value = e.dia ?? "";
        if (document.getElementById("o-cat-nova")) document.getElementById("o-cat-nova").value = e.catNova ?? "";
      };
      if (a === "cat" || a === "cat-nova") {
        guardarCampos();
        e.categoria = a === "cat-nova" ? "nova" : Number(alvo.dataset.valor);
        if (!e.nome.trim() && a === "cat") e.nome = ctx.estado.categorias.get(e.categoria)?.nome ?? "";
        folha.redesenhar(html()); devolverCampos();
        if (a === "cat-nova") document.getElementById("o-cat-nova").focus();
      }
      if (a === "alcance") { guardarCampos(); e.emDiante = alvo.dataset.valor === "diante"; folha.redesenhar(html()); devolverCampos(); }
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
        if (Number.isNaN(prev) || prev < 0) return erro("Previsto inválido. Use, por exemplo, 1.200,00.");
        if (dia !== null && !(Number.isInteger(dia) && dia >= 1 && dia <= 31)) return erro("O dia vai de 1 a 31.");
        if (normal && e.categoria == null) return erro("Escolha a categoria que alimenta este item.");
        const repetido = [...dados.itens, ...dados.receitas].find((i) => i.id !== item?.id && i.papel === "normal"
          && i.categoria_id === e.categoria && L.ehReceita(i) === receita);
        if (repetido) {
          return erro(`A categoria ${ctx.estado.categorias.get(e.categoria)?.nome ?? ""} já alimenta o item ${nomeDe(repetido)}. Use uma categoria própria (toque em + Nova), senão o mesmo gasto conta duas vezes.`);
        }
        alvo.disabled = true;
        try {
          let catId = e.categoria;
          if (catId === "nova") { catId = (await ctx.api.criarCategoria(e.catNova ?? "")).id; await ctx.recarregarCadastros(); }
          const nome = NOME_AUTO[item?.papel] ?? (e.nome.trim() || ctx.estado.categorias.get(catId)?.nome || "Item");
          const salvo = await ctx.api.salvarItem({ id: item?.id, papel: item?.papel ?? "normal", nome, categoria_id: catId,
            variavel: receita ? false : e.variavel, dia_vencimento: dia, tipo: receita ? "receita" : "despesa" });
          const alvoItem = novo ? salvo : item;
          if (novo || prev !== item.previsto || e.emDiante) {
            await ctx.api.definirPrevisto(alvoItem, mes, prev, e.emDiante);
          }
          fecharFolha();
          aviso(novo ? "Item adicionado." : "Orçamento salvo.");
          ctx.recarregar();
        } catch (err) {
          erro(/tipo/.test(err.message) ? "Rode no Supabase o comando das receitas antes de criar receitas." : err.message);
          alvo.disabled = false;
        }
      }
    },
  });
}
