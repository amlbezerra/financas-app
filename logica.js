// Regras de cálculo do app (sem tela e sem banco), as mesmas do app em Streamlit.

export const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
  "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez"];
export const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

// ---------- dinheiro ----------
export function centavosDeTexto(texto) {
  let t = String(texto ?? "").replace(/R\$|\s/g, "");
  if (!t) return NaN;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return NaN;
  return Math.round(Number(t) * 100);
}

export function brl(centavos, { sinal = false } = {}) {
  const abs = Math.abs(Math.round(centavos));
  const inteiro = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const txt = `R$ ${inteiro},${String(abs % 100).padStart(2, "0")}`;
  if (centavos < 0) return `− ${txt}`;
  return sinal && centavos > 0 ? `+ ${txt}` : txt;
}

// ---------- datas (sempre texto AAAA-MM-DD, como no banco) ----------
const dois = (n) => String(n).padStart(2, "0");

export function hojeISO(agora = new Date()) {
  return `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`;
}

export const mesDe = (iso) => iso.slice(0, 7);

export function somarMeses(mes, n) {
  const [a, m] = mes.split("-").map(Number);
  const total = a * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${dois((total % 12) + 1)}`;
}

export function fimDoMes(mes) {
  const [a, m] = mes.split("-").map(Number);
  return `${mes}-${dois(new Date(a, m, 0).getDate())}`;
}

export function nomeMes(mes, curto = false) {
  const [a, m] = mes.split("-").map(Number);
  return curto ? `${MESES_CURTOS[m - 1]}/${String(a).slice(2)}` : `${MESES[m - 1]} de ${a}`;
}

export function rotuloDia(iso) {
  const [a, m, d] = iso.split("-").map(Number);
  const dt = new Date(a, m - 1, d);
  return `${DIAS[dt.getDay()]}, ${d} de ${MESES_CURTOS[m - 1]}`;
}

// ---------- cartão ----------
export function faturaDaCompra(dataISO, diaFechamento) {
  const [a, m, d] = dataISO.split("-").map(Number);
  const mes = `${a}-${dois(m)}`;
  return d >= diaFechamento ? somarMeses(mes, 1) : mes;
}

export function dividirParcelas(totalCentavos, n) {
  const sinal = totalCentavos < 0 ? -1 : 1;
  const abs = Math.abs(totalCentavos);
  const base = Math.floor(abs / n), resto = abs % n;
  return Array.from({ length: n }, (_, i) => sinal * (base + (i < resto ? 1 : 0)));
}

/** Linhas para gravar em `lancamentos` (uma por parcela), igual ao lancar_manual do Python. */
export function montarLancamentos({ data, valorCentavos, tipo, conta, categoriaId = null,
                                    descricao = "", parcelas = 1, autor = null, compraId = null }) {
  if (!(valorCentavos > 0)) throw new Error("Informe um valor maior que zero.");
  if (parcelas > 1 && conta.tipo !== "cartao") throw new Error("Parcelamento só funciona em cartão.");
  const total = tipo === "receita" ? valorCentavos : -valorCentavos;
  const faturaBase = conta.tipo === "cartao" ? faturaDaCompra(data, conta.dia_fechamento) : null;
  const parcelado = parcelas > 1;
  return dividirParcelas(total, parcelas).map((v, i) => ({
    data, valor_centavos: v, conta_id: conta.id, categoria_id: categoriaId,
    descricao: descricao || null,
    fatura: faturaBase ? somarMeses(faturaBase, i) : null,
    compra_id: parcelado ? compraId : null,
    parcela: parcelado ? i + 1 : null,
    total_parcelas: parcelado ? parcelas : null,
    status: "pendente", origem: "manual", autor,
  }));
}

// ---------- consultas ----------
/** Filtro do PostgREST para o mês de referência: cartão pela fatura, conta pela data. */
export function filtroMes(mes) {
  return `fatura.eq.${mes},and(fatura.is.null,data.gte.${mes}-01,data.lte.${fimDoMes(mes)})`;
}

/** Totais do mês; pagamento de fatura (categoria de transferência) fica de fora. */
/**
 * Entrada numa categoria que teve gastos no mesmo conjunto é devolução (estorno, reembolso):
 * abate o gasto da categoria em vez de contar como receita.
 */
export function ehDevolucaoEm(lancamentos, categorias) {
  const comGasto = new Set(lancamentos.filter((l) => l.valor_centavos < 0 && l.categoria_id != null
    && !categorias.get(l.categoria_id)?.transferencia).map((l) => l.categoria_id));
  return (l) => l.valor_centavos > 0 && comGasto.has(l.categoria_id);
}

export function resumoMes(lancamentos, categorias) {
  let receitas = 0, despesas = 0, pendentes = 0;
  const porCat = new Map();
  const devolucao = ehDevolucaoEm(lancamentos, categorias);
  for (const l of lancamentos) {
    if (l.status === "pendente") pendentes++;
    const cat = categorias.get(l.categoria_id);
    if (cat?.transferencia) continue;
    if (l.valor_centavos > 0 && !devolucao(l)) { receitas += l.valor_centavos; continue; }
    despesas -= l.valor_centavos;
    const nome = cat?.nome ?? "Sem categoria";
    const atual = porCat.get(nome) ?? { nome, valor: 0, qtd: 0 };
    atual.valor -= l.valor_centavos; atual.qtd++;
    porCat.set(nome, atual);
  }
  const porCategoria = [...porCat.values()].filter((c) => c.valor > 0).sort((a, b) => b.valor - a.valor);
  return { receitas, despesas, resultado: receitas - despesas, pendentes, porCategoria };
}

export function agruparPorDia(lancamentos) {
  const grupos = [];
  for (const l of [...lancamentos].sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id)) {
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.data === l.data) ultimo.itens.push(l);
    else grupos.push({ data: l.data, itens: [l] });
  }
  return grupos;
}

// ---------- aparência ----------
export const CORES_CATEGORIA = ["#2F5D50", "#C08A1E", "#3E6FA8", "#A4473F",
  "#6E5BA6", "#3F8A86", "#B5651D", "#5C6B3A"];
export const NEUTRO = "#6B776F";

const TABELA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(texto) {
  let c = 0xFFFFFFFF;
  for (const b of new TextEncoder().encode(texto)) c = TABELA_CRC[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** Mesma cor que a categoria tem no app em Streamlit. */
export function corCategoria(nome) {
  if (!nome || nome === "Sem categoria") return NEUTRO;
  return CORES_CATEGORIA[crc32(nome) % CORES_CATEGORIA.length];
}

const ICONES = [["apart", "🏠"], ["aluguel", "🏠"], ["casa", "🏠"], ["condom", "🏢"],
  ["veícul", "🚗"], ["veicul", "🚗"], ["combust", "⛽"], ["transp", "🚌"], ["uber", "🚕"],
  ["claro", "📶"], ["internet", "📶"], ["celular", "📱"], ["stream", "📺"],
  ["saúde", "🩺"], ["saude", "🩺"], ["farm", "💊"], ["advog", "⚖️"], ["mercad", "🛒"],
  ["aliment", "🍽️"], ["restaur", "🍽️"], ["padar", "🥖"], ["lazer", "🎬"],
  ["educa", "📚"], ["escola", "📚"], ["pet", "🐾"], ["salár", "💰"], ["salar", "💰"],
  ["tarifa", "🏦"], ["imposto", "🧾"], ["cartão", "💳"], ["fatura", "💳"],
  ["presente", "🎁"], ["viag", "✈️"], ["roupa", "👕"], ["pessoa", "👤"],
  ["invest", "📈"], ["receb", "💵"], ["auxil", "🔬"], ["pesquis", "🔬"], ["sem categoria", "❔"]];

export function icone(nome) {
  const n = (nome ?? "").toLowerCase();
  return ICONES.find(([chave]) => n.includes(chave))?.[1] ?? "🏷️";
}

// ---------- período de "Meus gastos" (mês que começa num dia escolhido) ----------
export function somarDias(iso, n) {
  const [a, m, d] = iso.split("-").map(Number);
  return hojeISO(new Date(a, m - 1, d + n));
}

/** Início e fim do ciclo que contém `iso`, com o mês começando no dia `diaInicio`. */
export function periodoDe(iso, diaInicio) {
  let [a, m, d] = iso.split("-").map(Number);
  if (d < diaInicio) [a, m] = m === 1 ? [a - 1, 12] : [a, m - 1];
  const ini = `${a}-${dois(m)}-${dois(diaInicio)}`;
  const [a2, m2] = m === 12 ? [a + 1, 1] : [a, m + 1];
  return [ini, somarDias(`${a2}-${dois(m2)}-${dois(diaInicio)}`, -1)];
}

export function rotuloPeriodo([ini, fim]) {
  const r = (iso) => { const [, m, d] = iso.split("-").map(Number); return `${dois(d)}/${MESES_CURTOS[m - 1]}`; };
  return `${r(ini)} a ${r(fim)}`;
}

// ---------- orçamento (mesmas regras do orcamento.py) ----------
/** Rótulo, classe e detalhe de um item. Valores em centavos. */
export function statusItem(it, mes, hoje) {
  const prev = it.previsto, exe = it.executado;
  const tol = Math.max(100, Math.round(prev * 0.01));
  const mesHoje = mesDe(hoje), diaHoje = Number(hoje.slice(8, 10));
  const dif = exe - prev;

  if (it.variavel) {
    if (prev === 0 && exe === 0) return ["Defina o previsto", "neutro", ""];
    if (exe === 0) return ["Sem gastos", "neutro", ""];
    if (prev && dif > tol) return ["Passou do previsto", "acima", `${brl(dif)} acima`];
    return ["Dentro do previsto", "ok", prev ? `restam ${brl(-dif)}` : ""];
  }
  if (exe > 0) {
    if (prev && dif > tol) return ["Pago", "pago", `${brl(dif)} acima do previsto`];
    if (prev && -dif > tol) return ["Pago", "pago", `${brl(-dif)} abaixo do previsto`];
    return ["Pago", "pago", ""];
  }
  if (prev === 0) return ["Defina o previsto", "neutro", ""];
  const dia = it.dia;
  if (mes < mesHoje) return ["Não paga", "atrasada", ""];
  if (mes > mesHoje || !dia) return ["A pagar", "apagar", dia ? `vence dia ${dia}` : ""];
  if (diaHoje > dia) return ["Atrasada", "atrasada", `venceu dia ${dia}`];
  const faltam = dia - diaHoje;
  if (faltam <= 5) return ["Vence logo", "vence", faltam === 0 ? "vence hoje" : `vence em ${faltam} dia(s)`];
  return ["A pagar", "apagar", `vence dia ${dia}`];
}

/**
 * Previsto x executado de cada item. Cada despesa cai em um só item:
 * na categoria dela, se tiver item; senão em "Cartão de crédito" ou "Outras despesas".
 */
export const ehReceita = (it) => it.tipo === "receita";

export function execucaoOrcamento(todos, ajustesMes, lancamentos, categorias, contas, mes, hoje) {
  const itens = todos.filter((i) => !ehReceita(i));
  const tipoConta = new Map(contas.map((c) => [c.id, c.tipo]));
  const lanc = lancamentos.filter((l) => !categorias.get(l.categoria_id)?.transferencia);
  const orcadas = new Set(itens.filter((i) => i.papel === "normal" && i.categoria_id != null)
    .map((i) => i.categoria_id));
  const semItem = lanc.filter((l) => !orcadas.has(l.categoria_id) && l.valor_centavos < 0);
  const faturaTotal = -lanc.filter((l) => tipoConta.get(l.conta_id) === "cartao" && l.valor_centavos < 0)
    .reduce((s, l) => s + l.valor_centavos, 0) || 0;

  const resultado = itens.map((it) => {
    let v;
    if (it.papel === "normal") {
      v = -lanc.filter((l) => l.categoria_id === it.categoria_id).reduce((s, l) => s + l.valor_centavos, 0);
    } else {
      const tipo = it.papel === "cartao" ? "cartao" : "corrente";
      v = -semItem.filter((l) => tipoConta.get(l.conta_id) === tipo).reduce((s, l) => s + l.valor_centavos, 0);
    }
    v = v || 0;
    const item = {
      ...it, variavel: Boolean(it.variavel), dia: it.dia_vencimento ?? null,
      previsto: ajustesMes.get(it.id) ?? it.previsto_centavos, executado: Math.max(v, 0),
      previstoPadrao: it.previsto_centavos, ajustadoNoMes: ajustesMes.has(it.id),
    };
    [item.rotulo, item.classe, item.detalhe] = statusItem(item, mes, hoje);
    return item;
  });

  // Receitas: cada entrada cai no item da sua categoria; o resto vai para "outras entradas"
  const recItens = todos.filter(ehReceita);
  const recCats = new Set(recItens.map((i) => i.categoria_id));
  const entradas = lanc.filter((l) => l.valor_centavos > 0);
  const receitas = recItens.map((it) => {
    const item = {
      ...it, dia: it.dia_vencimento ?? null,
      previsto: ajustesMes.get(it.id) ?? it.previsto_centavos,
      executado: entradas.filter((l) => l.categoria_id === it.categoria_id).reduce((s, l) => s + l.valor_centavos, 0),
      previstoPadrao: it.previsto_centavos, ajustadoNoMes: ajustesMes.has(it.id),
    };
    [item.rotulo, item.classe, item.detalhe] = statusReceita(item, mes, hoje);
    return item;
  });
  const outrasReceitas = entradas.filter((l) => !recCats.has(l.categoria_id) && !ehDevolucaoEm(lanc, categorias)(l)).reduce((s, l) => s + l.valor_centavos, 0);
  const devolucao = ehDevolucaoEm(lanc, categorias);
  const devolvido = entradas.filter(devolucao).reduce((s, l) => s + l.valor_centavos, 0);
  const real = {
    receitas: entradas.reduce((s, l) => s + l.valor_centavos, 0) - devolvido,
    despesas: (-lanc.filter((l) => l.valor_centavos < 0).reduce((s, l) => s + l.valor_centavos, 0) || 0) - devolvido,
  };
  return { itens: resultado, faturaTotal, receitas, outrasReceitas, real };
}

/** Selo de uma receita prevista: recebida, a receber ou atrasada. */
export function statusReceita(it, mes, hoje) {
  const prev = it.previsto, rec = it.executado;
  const tol = Math.max(100, Math.round(prev * 0.01));
  const mesHoje = mesDe(hoje), diaHoje = Number(hoje.slice(8, 10));
  if (rec > 0) {
    if (prev && prev - rec > tol) return ["Recebido", "pago", `${brl(prev - rec)} a menos que o previsto`];
    if (prev && rec - prev > tol) return ["Recebido", "pago", `${brl(rec - prev)} a mais que o previsto`];
    return ["Recebido", "pago", ""];
  }
  if (prev === 0) return ["Defina o previsto", "neutro", ""];
  const dia = it.dia;
  if (mes < mesHoje) return ["Não recebido", "atrasada", ""];
  if (mes > mesHoje || !dia) return ["A receber", "apagar", dia ? `cai dia ${dia}` : ""];
  if (diaHoje > dia) return ["Atrasado", "atrasada", `era para cair dia ${dia}`];
  return ["A receber", "apagar", dia === diaHoje ? "cai hoje" : `cai dia ${dia}`];
}

/** Previsto de um item num mês (com o ajuste daquele mês, se houver). */
const previstoNoMes = (it, ajustes, mes) => ajustes.get(mes)?.get(it.id) ?? it.previsto_centavos;

/**
 * Sobra de cada mês do ano até `ate`: real (entrou − saiu) e prevista pelo orçamento.
 * Só conta meses que têm lançamentos, para não somar previsões de antes de começar a usar o app.
 */
export function acumuladoAno(evolucao, itens, ajustesPorMes, ate) {
  const ano = ate.slice(0, 4);
  const meses = evolucao.filter((e) => e.mes.startsWith(ano) && e.mes <= ate)
    .sort((a, b) => a.mes.localeCompare(b.mes));
  const linhas = meses.map((e) => {
    const prevRec = itens.filter(ehReceita).reduce((s, i) => s + previstoNoMes(i, ajustesPorMes, e.mes), 0);
    const prevDesp = itens.filter((i) => !ehReceita(i)).reduce((s, i) => s + previstoNoMes(i, ajustesPorMes, e.mes), 0);
    return { mes: e.mes, real: Number(e.receitas) - Number(e.despesas), previsto: prevRec - prevDesp, temPrevisao: prevRec > 0 };
  });
  return { linhas, real: linhas.reduce((s, l) => s + l.real, 0), previsto: linhas.reduce((s, l) => s + l.previsto, 0) };
}

// ---------- conciliação (mesmas regras do conciliacao.py) ----------
export const TOLERANCIA_DIAS = 3;

/** Pendentes compatíveis: mesma conta e valor; cartão pela fatura, conta pela data (± dias). */
export function candidatosDe(linha, pendentes, tolerancia = TOLERANCIA_DIAS) {
  const ini = somarDias(linha.data, -tolerancia), fim = somarDias(linha.data, tolerancia);
  return pendentes.filter((p) => p.conta_id === linha.conta_id && p.valor_centavos === linha.valor_centavos
    && (linha.fatura ? p.fatura === linha.fatura : p.data >= ini && p.data <= fim)).map((p) => p.id);
}

/** Decide o destino de cada linha: vincular (par único nos dois sentidos), revisão ou lançamento novo. */
export function planejarConciliacao(linhas, pendentes, tolerancia = TOLERANCIA_DIAS) {
  const cands = new Map(linhas.map((l) => [l.id, candidatosDe(l, pendentes, tolerancia)]));
  const porCand = new Map();
  for (const [linhaId, ids] of cands) for (const c of ids) porCand.set(c, (porCand.get(c) ?? 0) + 1);
  return linhas.map((linha) => {
    const ids = cands.get(linha.id);
    if (ids.length === 1 && porCand.get(ids[0]) === 1) return { linha, acao: "vincular", lancamentoId: ids[0] };
    if (ids.length) return { linha, acao: "revisao", candidatos: ids };
    return { linha, acao: "novo" };
  });
}

/** Categoria sugerida pela regra de texto mais específica (maior padrão contido na descrição). */
export function sugerirCategoria(descricao, regras) {
  const d = (descricao ?? "").toUpperCase();
  const r = regras.filter((x) => d.includes(x.padrao.toUpperCase()))
    .sort((a, b) => b.padrao.length - a.padrao.length)[0];
  return r ? r.categoria_id : null;
}

/**
 * Pagamento de fatura reconhecido pela descrição: no cartão é o crédito "pagamento recebido"
 * da fatura anterior; na conta corrente é o débito que paga o cartão. Os dois são transferência.
 */
export function ehPagamentoFatura(descricao, valor, tipoConta) {
  const d = (descricao ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  if (tipoConta === "cartao") {
    return valor > 0 && /\b(PAGAMENTO|PAGTO|PGTO|PAG)\b/.test(d) && !/ESTORNO|CASHBACK|REEMBOLSO/.test(d);
  }
  return valor < 0 && /FATURA|CART(AO)?\.? ?(DE )?CRED|(PGTO|PAGTO|PAGAMENTO) (DE )?CART|OUROCARD/.test(d);
}

/** Aplicação ou resgate de investimento na conta corrente, reconhecido pela descrição. */
export function ehInvestimento(descricao, tipoConta) {
  if (tipoConta === "cartao") return false;
  const d = (descricao ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  return /TESOURO|APLICACAO|\bAPLIC\b|RESGATE|\bCDB\b|\bLCI\b|\bLCA\b|POUPANCA|RENDE FACIL|INVESTIMENTO|FUNDO DE INV/.test(d);
}

/** O nome do ativo guarda a instituição como prefixo ("Nubank · Tesouro Selic 2031"); sem prefixo é BB. */
export const SEP_INST = " · ";
export function instituicaoDe(ativo) {
  const k = (ativo ?? "").indexOf(SEP_INST);
  return k > 0 ? ativo.slice(0, k) : "BB";
}
export function nomeDoAtivo(ativo) {
  const k = (ativo ?? "").indexOf(SEP_INST);
  return k > 0 ? ativo.slice(k + SEP_INST.length) : ativo;
}
export const comInstituicao = (inst, nome) => `${inst}${SEP_INST}${nome}`;

/**
 * Resumo dos investimentos: para cada instituição vale a posição mais recente; os totais somam
 * as instituições. O rendimento soma o que os relatórios permitem calcular
 * (saldo final − saldo inicial − entradas + saídas).
 */
export function resumoInvestimentos(posicoes) {
  if (!posicoes?.length) return null;
  const soma = (lista, campo) => lista.reduce((s, p) => s + (Number(p[campo]) || 0), 0);
  const grupos = new Map();
  for (const p of posicoes) {
    const inst = instituicaoDe(p.ativo);
    const chave = `${inst}|${p.data}`;
    if (!grupos.has(chave)) grupos.set(chave, { instituicao: inst, data: p.data, ativos: [] });
    grupos.get(chave).ativos.push(p);
  }
  const todos = [...grupos.values()].map((g) => ({
    ...g, bruto: soma(g.ativos, "bruto_centavos"), liquido: soma(g.ativos, "liquido_centavos"),
  })).sort((a, b) => b.data.localeCompare(a.data) || a.instituicao.localeCompare(b.instituicao));
  const atuais = [];
  for (const g of todos) if (!atuais.some((a) => a.instituicao === g.instituicao)) atuais.push(g);
  for (const g of atuais) g.ativos.sort((a, b) => b.bruto_centavos - a.bruto_centavos);
  const ativos = atuais.flatMap((g) => g.ativos);
  const comRend = ativos.filter((p) => p.bruto_inicio_centavos != null);
  return {
    data: atuais.map((g) => g.data).sort().at(-1), instituicoes: atuais, historico: todos,
    bruto: soma(ativos, "bruto_centavos"), liquido: soma(ativos, "liquido_centavos"),
    rendimento: comRend.length ? soma(comRend, "bruto_centavos") - soma(comRend, "bruto_inicio_centavos")
      - soma(comRend, "entradas_centavos") + soma(comRend, "saidas_centavos") : null,
  };
}

/** Sugestão de texto para uma regra: palavras da descrição sem números, datas e horas. */
export function padraoSugerido(descricao) {
  return (descricao ?? "").toUpperCase().split(/\s+/)
    .filter((p) => p && !/\d/.test(p) && !["COM", "DE", "DA", "DO", "E"].includes(p))
    .slice(0, 4).join(" ").replace(/[*\-–]+$/, "").trim();
}

export const ITENS_PADRAO = [
  ["Apartamento", "Apartamento", "normal", false],
  ["Veículo", "Veículo", "normal", false],
  ["Claro (internet, celular e TV)", "Claro", "normal", false],
  ["Plano de saúde", "Plano de saúde", "normal", false],
  ["Advogado (superendividamento)", "Advogado (superendividamento)", "normal", false],
  ["Advogado (ação contra bets)", "Advogado (ação contra bets)", "normal", false],
  ["Combustível", "Combustível", "normal", true],
  ["Cartão de crédito", null, "cartao", true],
  ["Outras despesas", null, "outros", true],
];
