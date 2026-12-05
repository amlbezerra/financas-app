// Modo de demonstração (abra o app com ?demo no endereço): um Supabase de mentira, em memória,
// com dados fictícios. Nada é gravado de verdade. Também é usado nos testes.
import * as L from "./logica.js";

const ESQUEMA = {
  contas: { id: true, unicos: [["nome"]], padrao: { dia_fechamento: null, saldo_inicial_centavos: null, saldo_inicial_data: null } },
  categorias: { id: true, unicos: [["nome"]], padrao: { transferencia: 0 } },
  regras_categoria: { id: true, unicos: [["padrao"]] },
  lancamentos: { id: true, padrao: { categoria_id: null, descricao: null, fatura: null, compra_id: null, parcela: null,
                                     total_parcelas: null, status: "pendente", autor: null } },
  extrato_linhas: { id: true, unicos: [["conta_id", "id_externo"]],
                    padrao: { situacao: "nova", lancamento_id: null, fatura: null, lote: null, descricao: null } },
  orcamento: { id: true, padrao: { categoria_id: null, papel: "normal", tipo: "despesa", previsto_centavos: 0, variavel: 0,
                                   dia_vencimento: null, ordem: 0, ativo: 1 } },
  orcamento_mes: { unicos: [["item_id", "mes"]] },
  ajustes: { unicos: [["chave"]] },
  membros: { unicos: [["email"]] },
  investimento_posicoes: { id: true, unicos: [["data", "ativo"]],
    padrao: { inicio: null, bruto_inicio_centavos: null, entradas_centavos: null, saidas_centavos: null, ir_centavos: null } },
};

const agora = () => new Date().toISOString().slice(0, 19).replace("T", " ");

// ------------------------------------------------------------------ filtros
function comparar(campo, op, valor) {
  if (op === "is") return valor === null || valor === "null" ? campo == null : campo === valor;
  if (campo == null) return false;
  if (typeof campo === "number" && typeof valor === "string") valor = Number(valor);
  switch (op) {
    case "eq": return campo === valor;
    case "neq": return campo !== valor;
    case "gt": return campo > valor;
    case "gte": return campo >= valor;
    case "lt": return campo < valor;
    case "lte": return campo <= valor;
    case "in": return valor.some((v) => comparar(campo, "eq", v));
    default: throw new Error("operador não suportado: " + op);
  }
}

function dividirTopo(texto) {
  const partes = []; let nivel = 0, atual = "";
  for (const c of texto) {
    if (c === "(") nivel++;
    if (c === ")") nivel--;
    if (c === "," && nivel === 0) { partes.push(atual); atual = ""; } else atual += c;
  }
  if (atual) partes.push(atual);
  return partes;
}
function filtroOr(texto, todas = false) {
  const conds = dividirTopo(texto).map((p) => {
    if (p.startsWith("and(")) return filtroOr(p.slice(4, -1), true);
    if (p.startsWith("or(")) return filtroOr(p.slice(3, -1), false);
    const i = p.indexOf("."), j = p.indexOf(".", i + 1);
    const col = p.slice(0, i), op = p.slice(i + 1, j), v = p.slice(j + 1);
    return (r) => comparar(r[col], op, v);
  });
  return todas ? (r) => conds.every((f) => f(r)) : (r) => conds.some((f) => f(r));
}

// ------------------------------------------------------------------ consulta
class Consulta {
  constructor(banco, tabela) {
    Object.assign(this, { banco, tabela, filtros: [], ordens: [], limite: null, op: "select",
                          colunas: "*", modo: null, retornar: false, contagem: null, cabeca: false });
  }
  select(colunas = "*", opcoes = {}) {
    if (this.op === "select") { this.colunas = colunas; this.contagem = opcoes.count ?? null; this.cabeca = !!opcoes.head; }
    else { this.retornar = true; this.colunas = colunas; }
    return this;
  }
  insert(dados) { this.op = "insert"; this.dados = [].concat(dados); return this; }
  upsert(dados, opcoes = {}) { this.op = "upsert"; this.dados = [].concat(dados); this.opcoes = opcoes; return this; }
  update(dados) { this.op = "update"; this.dados = dados; return this; }
  delete() { this.op = "delete"; return this; }
  _f(col, op, v) { this.filtros.push((r) => comparar(r[col], op, v)); return this; }
  eq(c, v) { return this._f(c, "eq", v); }
  neq(c, v) { return this._f(c, "neq", v); }
  gt(c, v) { return this._f(c, "gt", v); }
  gte(c, v) { return this._f(c, "gte", v); }
  lt(c, v) { return this._f(c, "lt", v); }
  lte(c, v) { return this._f(c, "lte", v); }
  in(c, v) { return this._f(c, "in", v); }
  is(c, v) { return this._f(c, "is", v); }
  not(c, op, v) { this.filtros.push((r) => !comparar(r[c], op, v)); return this; }
  or(texto) { this.filtros.push(filtroOr(texto)); return this; }
  order(col, { ascending = true } = {}) { this.ordens.push([col, ascending]); return this; }
  limit(n) { this.limite = n; return this; }
  single() { this.modo = "single"; return this; }
  maybeSingle() { this.modo = "maybe"; return this; }
  then(ok, erro) {
    return new Promise((r) => setTimeout(r, this.banco.atraso)).then(() => {
      try { return this._executar(); } catch (e) { return { data: null, error: { message: e.message } }; }
    }).then(ok, erro);
  }

  _projetar(linhas) {
    if (this.colunas.trim() === "*") return linhas.map((l) => ({ ...l }));
    const cols = this.colunas.split(",").map((c) => c.trim());
    return linhas.map((l) => Object.fromEntries(cols.map((c) => [c, l[c] ?? null])));
  }
  _resultado(linhas) {
    let data = this._projetar(linhas);
    if (this.modo === "single") {
      if (data.length !== 1) return { data: null, error: { message: "JSON object requested, multiple (or no) rows returned" } };
      data = data[0];
    } else if (this.modo === "maybe") {
      if (data.length > 1) return { data: null, error: { message: "multiple rows returned" } };
      data = data[0] ?? null;
    }
    return { data, error: null };
  }
  _executar() {
    const t = this.banco.tabelas[this.tabela];
    const esq = ESQUEMA[this.tabela];
    if (!t) throw new Error(`relation "${this.tabela}" does not exist`);
    const passa = (r) => this.filtros.every((f) => f(r));

    if (this.op === "select") {
      let linhas = t.filter(passa);
      const total = linhas.length;
      for (const [col, asc] of [...this.ordens].reverse()) {
        linhas = [...linhas].sort((a, b) => {
          const x = a[col], y = b[col];
          if (x == null && y == null) return 0;
          if (x == null) return asc ? 1 : -1;
          if (y == null) return asc ? -1 : 1;
          return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1);
        });
      }
      if (this.limite != null) linhas = linhas.slice(0, this.limite);
      if (this.cabeca) return { data: null, count: total, error: null };
      return { ...this._resultado(linhas), count: this.contagem ? total : null };
    }
    if (this.op === "insert" || this.op === "upsert") {
      const chaves = this.op === "upsert" && this.opcoes.onConflict
        ? this.opcoes.onConflict.split(",").map((c) => c.trim()) : null;
      const afetadas = [];
      for (const d of this.dados) {
        const conflito = (cols) => t.find((r) => cols.every((c) => r[c] === d[c]));
        if (chaves) {
          const existe = conflito(chaves);
          if (existe) {
            if (!this.opcoes.ignoreDuplicates) { Object.assign(existe, d); afetadas.push(existe); }
            continue;
          }
        }
        for (const u of esq.unicos ?? []) {
          if (conflito(u)) throw new Error(`duplicate key value violates unique constraint (${u.join(", ")})`);
        }
        const nova = { ...(esq.padrao ?? {}), ...d };
        if (esq.id && nova.id == null) nova.id = ++this.banco.sequencia;
        if (this.tabela === "lancamentos" && !nova.criado_em) nova.criado_em = agora();
        if (this.tabela === "extrato_linhas" && !nova.importado_em) nova.importado_em = agora();
        t.push(nova);
        afetadas.push(nova);
      }
      return this.retornar ? this._resultado(afetadas) : { data: null, error: null };
    }
    if (this.op === "update") {
      const alvo = t.filter(passa);
      for (const r of alvo) Object.assign(r, this.dados);
      return this.retornar ? this._resultado(alvo) : { data: null, error: null };
    }
    if (this.op === "delete") {
      const fica = t.filter((r) => !passa(r));
      this.banco.tabelas[this.tabela] = fica;
      return { data: null, error: null };
    }
    throw new Error("operação desconhecida");
  }
}

// ------------------------------------------------------------------ cliente
export function criarSupabaseFalso({ tabelas = {}, logado = true, atraso = 0 } = {}) {
  const banco = { tabelas: Object.fromEntries(Object.keys(ESQUEMA).map((t) => [t, tabelas[t] ?? []])),
                  sequencia: 1000, atraso };
  let sessao = logado ? { user: { email: "demo@exemplo.com" } } : null;
  const t = (n) => banco.tabelas[n];

  const rpcs = {
    saldo_contas({ dia }) {
      return t("contas").filter((c) => c.tipo === "corrente" && c.saldo_inicial_centavos != null)
        .sort((a, b) => a.nome.localeCompare(b.nome)).map((c) => {
          const [ini, fim, sinal] = dia >= c.saldo_inicial_data ? [c.saldo_inicial_data, dia, 1] : [dia, c.saldo_inicial_data, -1];
          const mov = t("lancamentos").filter((l) => l.conta_id === c.id && l.status === "confirmado"
            && l.data > ini && l.data <= fim).reduce((s, l) => s + l.valor_centavos, 0);
          return { conta_id: c.id, nome: c.nome, saldo_centavos: c.saldo_inicial_centavos + sinal * mov };
        });
    },
    evolucao_mensal({ ate, qtd = 6 }) {
      const transf = new Set(t("categorias").filter((c) => c.transferencia).map((c) => c.id));
      const meses = new Map();
      for (const l of t("lancamentos")) {
        const m = l.fatura ?? l.data.slice(0, 7);
        if (l.status === "cancelado" || transf.has(l.categoria_id) || m > ate) continue;
        const x = meses.get(m) ?? { mes: m, receitas: 0, despesas: 0 };
        if (l.valor_centavos > 0) x.receitas += l.valor_centavos; else x.despesas -= l.valor_centavos;
        meses.set(m, x);
      }
      return [...meses.values()].sort((a, b) => b.mes.localeCompare(a.mes)).slice(0, qtd);
    },
  };

  return {
    banco,
    from: (tabela) => new Consulta(banco, tabela),
    rpc: async (nome, args) => {
      await new Promise((r) => setTimeout(r, atraso));
      try { return { data: rpcs[nome](args), error: null }; } catch (e) { return { data: null, error: { message: e.message } }; }
    },
    auth: {
      getSession: async () => ({ data: { session: sessao } }),
      signInWithPassword: async ({ email }) => { sessao = { user: { email } }; return { error: null }; },
      signOut: async () => { sessao = null; return { error: null }; },
    },
  };
}

// ------------------------------------------------------------------ dados fictícios
export function dadosDemo(hoje = L.hojeISO()) {
  const mesHoje = L.mesDe(hoje);
  const contas = [
    { id: 1, nome: "Banco do Brasil", tipo: "corrente", dia_fechamento: null,
      saldo_inicial_centavos: 412000, saldo_inicial_data: `${L.somarMeses(mesHoje, -6)}-28` },
    { id: 2, nome: "Itaú", tipo: "corrente", dia_fechamento: null,
      saldo_inicial_centavos: 95000, saldo_inicial_data: `${L.somarMeses(mesHoje, -6)}-28` },
    { id: 3, nome: "Nubank", tipo: "cartao", dia_fechamento: 5, saldo_inicial_centavos: null, saldo_inicial_data: null },
  ];
  const nomes = ["Apartamento", "Veículo", "Claro", "Plano de saúde", "Advogado (superendividamento)",
    "Advogado (ação contra bets)", "Combustível", "Mercado", "Alimentação", "Farmácia", "Lazer", "Salário",
    "Casa", "Pagamento de fatura", "Investimento"];
  const categorias = nomes.map((nome, i) => ({ id: i + 1, nome, transferencia: nome === "Pagamento de fatura" ? 1 : 0 }));
  const cat = (n) => categorias.find((c) => c.nome === n).id;

  let semente = 7;
  const sorte = () => (semente = (semente * 16807) % 2147483647) / 2147483647;
  const lancamentos = [];
  let id = 1;
  const add = (data, reais, contaId, categoria, descricao, extra = {}) => {
    if (data > hoje) return;
    const conta = contas.find((c) => c.id === contaId);
    const recente = data > L.somarDias(hoje, -3);
    lancamentos.push({ id: id++, data, valor_centavos: Math.round(reais * 100), conta_id: contaId,
      categoria_id: categoria ? cat(categoria) : null, descricao,
      fatura: conta.tipo === "cartao" ? L.faturaDaCompra(data, conta.dia_fechamento) : null,
      compra_id: null, parcela: null, total_parcelas: null,
      status: recente ? "pendente" : "confirmado", origem: recente ? "manual" : "importado", autor: null, ...extra });
  };
  const dia = (mes, d) => `${mes}-${String(d).padStart(2, "0")}`;
  for (let k = -5; k <= 0; k++) {
    const mes = L.somarMeses(mesHoje, k);
    add(dia(mes, 5), 7586.07, 1, "Salário", "Salário");
    add(dia(mes, 6), 2100, 2, "Salário", "Salário");
    add(dia(mes, 10), -2500, 1, "Apartamento", "Aluguel");
    add(dia(mes, 15), -1200, 1, "Veículo", "Financiamento do carro");
    add(dia(mes, 20), -349.9, 1, "Claro", "Claro internet, celular e TV");
    add(dia(mes, 5), -(800 + Math.round(sorte() * 180)), 2, "Plano de saúde", "Plano de saúde");
    if (k < 0) add(dia(mes, 25), -500, 1, "Advogado (superendividamento)", "Honorários");
    add(dia(mes, 25), -400, 2, "Advogado (ação contra bets)", "Honorários");
    add(dia(mes, 9), -(1500 + Math.round(sorte() * 400)), 1, "Pagamento de fatura", "Fatura Nubank");
    for (const d of [3, 11, 18, 26]) add(dia(mes, d), -(240 + Math.round(sorte() * 220)), 3, "Mercado", "Supermercado");
    for (const d of [7, 21]) add(dia(mes, d), -(180 + Math.round(sorte() * 120)), 3, "Combustível", "Posto");
    for (const d of [12, 16, 23]) add(dia(mes, d), -(38 + Math.round(sorte() * 50)), 3, "Alimentação", "iFood");
    add(dia(mes, 14), -(45 + Math.round(sorte() * 40)), 3, "Farmácia", "Drogaria");
    add(dia(mes, 19), -(60 + Math.round(sorte() * 90)), 3, "Lazer", "Cinema");
  }
  // importados sem categoria (para a tela Revisar)
  for (const [d, v, desc] of [[2, -18.5, "Compra com Cartão 02/11 08:14 PADARIA PAO QUENTE"],
    [8, -32.9, "Compra com Cartão 08/11 19:40 PADARIA PAO QUENTE"], [12, -64.0, "Pix - Enviado 12/11 ACADEMIA FORMA"],
    [16, -27.5, "Compra com Cartão 16/11 12:03 FARMACIA POPULAR"], [6, -500, "Pagamento de Boleto ADV SILVA"]]) {
    const data = dia(mesHoje, d);
    if (data <= L.somarDias(hoje, -3)) {
      lancamentos.push({ id: id++, data, valor_centavos: Math.round(v * 100), conta_id: 1, categoria_id: null, descricao: desc,
        fatura: null, compra_id: null, parcela: null, total_parcelas: null, status: "confirmado", origem: "importado", autor: null });
    }
  }
  // aplicação no Tesouro, vinda do extrato
  {
    lancamentos.push({ id: id++, data: L.somarDias(hoje, -20), valor_centavos: -50000, conta_id: 1, categoria_id: cat("Investimento"),
      descricao: "Tesouro Direto - Aplicação", fatura: null, compra_id: null, parcela: null, total_parcelas: null,
      status: "confirmado", origem: "importado", autor: null });
  }
  // lançado à mão e nunca apareceu no extrato
  lancamentos.push({ id: id++, data: L.somarDias(hoje, -12), valor_centavos: -4500, conta_id: 1, categoria_id: cat("Lazer"),
    descricao: "Ingresso show", fatura: null, compra_id: null, parcela: null, total_parcelas: null,
    status: "pendente", origem: "manual", autor: "Demonstração" });
  // dois lançamentos iguais e uma linha de extrato que pode ser qualquer um deles
  const d2 = L.somarDias(hoje, -2);
  for (const desc of ["Presente aniversário", "Vaquinha do trabalho"]) {
    lancamentos.push({ id: id++, data: d2, valor_centavos: -5000, conta_id: 1, categoria_id: cat("Lazer"), descricao: desc,
      fatura: null, compra_id: null, parcela: null, total_parcelas: null, status: "pendente", origem: "manual", autor: "Demonstração" });
  }
  const extrato_linhas = [{ id: 900, conta_id: 1, id_externo: "demo-1", data: d2, valor_centavos: -5000,
    descricao: "Pix - Enviado", fatura: null, situacao: "revisao", lancamento_id: null, lote: "demo", importado_em: `${hoje} 08:00:00` }];
  // compra parcelada com faturas pela frente
  const inicio = dia(L.somarMeses(mesHoje, -2), 12);
  const fat0 = L.faturaDaCompra(inicio, 5);
  for (let i = 0; i < 10; i++) {
    const fatura = L.somarMeses(fat0, i);
    lancamentos.push({ id: id++, data: inicio, valor_centavos: -38990, conta_id: 3, categoria_id: cat("Casa"), descricao: "Geladeira",
      fatura, compra_id: "demo", parcela: i + 1, total_parcelas: 10, status: fatura <= mesHoje ? "confirmado" : "pendente",
      origem: "manual", autor: null });
  }
  const previstos = { "Apartamento": [250000, 10], "Veículo": [120000, 15], "Claro": [34990, 20],
    "Plano de saúde": [80000, 5], "Advogado (superendividamento)": [50000, 25], "Advogado (ação contra bets)": [40000, 25],
    "Combustível": [40000, null] };
  const orcamento = L.ITENS_PADRAO.map(([nome, c, papel, variavel], i) => ({
    id: 500 + i, nome, categoria_id: c ? cat(c) : null, papel, variavel: variavel ? 1 : 0,
    previsto_centavos: c ? previstos[c][0] : (papel === "cartao" ? 250000 : 60000),
    dia_vencimento: c ? previstos[c][1] : (papel === "cartao" ? 10 : null), ordem: i, ativo: 1, tipo: "despesa" }));
  orcamento.push({ id: 520, nome: "Salários", categoria_id: cat("Salário"), papel: "normal", variavel: 0, tipo: "receita",
    previsto_centavos: 968607, dia_vencimento: 6, ordem: 20, ativo: 1 });
  return {
    contas, categorias, lancamentos, extrato_linhas, orcamento,
    regras_categoria: [{ id: 1, padrao: "IFOOD", categoria_id: cat("Alimentação") }],
    ajustes: [{ chave: "orcamento_semeado", valor: "1" }, { chave: "receitas_semeadas", valor: "1" },
              { chave: "dia_inicio_mes", valor: "4" }],
    membros: [{ email: "demo@exemplo.com", nome: "Demonstração" }],
    investimento_posicoes: [
      { id: 1, data: L.somarDias(hoje, -40), inicio: L.somarDias(hoje, -200), ativo: "TESOURO RESERVA 2036",
        bruto_inicio_centavos: 49999, entradas_centavos: 0, saidas_centavos: 0, bruto_centavos: 54420, ir_centavos: 980, liquido_centavos: 53440 },
      { id: 2, data: L.somarDias(hoje, -3), inicio: L.somarDias(hoje, -170), ativo: "TESOURO RESERVA 2036",
        bruto_inicio_centavos: 49999, entradas_centavos: 50000, saidas_centavos: 0, bruto_centavos: 105493, ir_centavos: 1236, liquido_centavos: 104257 },
      { id: 3, data: L.somarDias(hoje, -3), inicio: L.somarDias(hoje, -170), ativo: "CDB BB 100% CDI",
        bruto_inicio_centavos: 200000, entradas_centavos: 0, saidas_centavos: 0, bruto_centavos: 212040, ir_centavos: 2408, liquido_centavos: 209632 },
    ],
  };
}

export function criarSupabaseDemo() {
  const p = new URLSearchParams(location.search);
  return criarSupabaseFalso({ tabelas: dadosDemo(), logado: !p.has("login"), atraso: 60 });
}
