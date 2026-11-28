// Modo de demonstração: abra o app com ?demo no endereço. Dados fictícios, nada é gravado.
import * as L from "./logica.js";

export function criarApiDemo() {
  const parametros = new URLSearchParams(location.search);
  let logado = !parametros.has("login");
  const hoje = L.hojeISO();
  const mesHoje = L.mesDe(hoje);

  const contas = [
    { id: 1, nome: "Banco do Brasil", tipo: "corrente", dia_fechamento: null },
    { id: 2, nome: "Itaú", tipo: "corrente", dia_fechamento: null },
    { id: 3, nome: "Nubank", tipo: "cartao", dia_fechamento: 5 },
  ];
  const nomesCat = ["Apartamento", "Veículo", "Claro", "Plano de saúde", "Advogado (superendividamento)",
    "Advogado (ação contra bets)", "Combustível", "Mercado", "Alimentação", "Farmácia", "Lazer",
    "Salário", "Pagamento de fatura"];
  const categorias = nomesCat.map((nome, i) => ({ id: i + 1, nome, transferencia: nome === "Pagamento de fatura" ? 1 : 0 }));
  const cat = (nome) => categorias.find((c) => c.nome === nome).id;

  let semente = 7;
  const sorte = () => (semente = (semente * 16807) % 2147483647) / 2147483647;
  const lancs = [];
  let proximoId = 1;
  const add = (data, reais, contaId, categoria, descricao, extra = {}) => {
    if (data > hoje && !extra.fatura) return;
    const conta = contas.find((c) => c.id === contaId);
    const confirmado = L.mesDe(data) < mesHoje || data <= L.hojeISO(new Date(Date.now() - 3 * 864e5));
    lancs.push({
      id: proximoId++, data, valor_centavos: Math.round(reais * 100), conta_id: contaId,
      categoria_id: categoria ? cat(categoria) : null, descricao,
      fatura: conta.tipo === "cartao" ? L.faturaDaCompra(data, conta.dia_fechamento) : null,
      parcela: null, total_parcelas: null, status: confirmado ? "confirmado" : "pendente", ...extra,
    });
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
    add(dia(mes, 25), -500, 1, "Advogado (superendividamento)", "Honorários");
    add(dia(mes, 25), -400, 2, "Advogado (ação contra bets)", "Honorários");
    add(dia(mes, 9), -(1500 + Math.round(sorte() * 400)), 1, "Pagamento de fatura", "Fatura Nubank");
    for (const d of [3, 11, 18, 26]) add(dia(mes, d), -(240 + Math.round(sorte() * 220)), 3, "Mercado", "Supermercado");
    for (const d of [7, 21]) add(dia(mes, d), -(180 + Math.round(sorte() * 60)), 3, "Combustível", "Posto");
    for (const d of [12, 16, 23]) add(dia(mes, d), -(38 + Math.round(sorte() * 50)), 3, "Alimentação", "iFood");
    add(dia(mes, 14), -(45 + Math.round(sorte() * 40)), 3, "Farmácia", "Drogaria");
    add(dia(mes, 19), -(60 + Math.round(sorte() * 90)), 3, "Lazer", "Cinema");
    add(dia(mes, 17), -27.5, 1, null, "PIX ENVIADO");
  }
  // compra parcelada que ainda tem faturas pela frente
  const inicio = dia(L.somarMeses(mesHoje, -2), 12);
  const fat0 = L.faturaDaCompra(inicio, 5);
  for (let i = 0; i < 10; i++) {
    const fatura = L.somarMeses(fat0, i);
    lancs.push({ id: proximoId++, data: inicio, valor_centavos: -38990, conta_id: 3, categoria_id: null,
      descricao: "Geladeira", fatura, parcela: i + 1, total_parcelas: 10,
      status: fatura <= mesHoje ? "confirmado" : "pendente" });
  }

  const saldoInicial = { 1: { data: dia(L.somarMeses(mesHoje, -6), 28), valor: 412000 },
                         2: { data: dia(L.somarMeses(mesHoje, -6), 28), valor: 95000 } };
  const transf = new Set(categorias.filter((c) => c.transferencia).map((c) => c.id));
  const mesRef = (l) => l.fatura ?? L.mesDe(l.data);
  const espera = (v) => new Promise((r) => setTimeout(() => r(structuredClone(v)), 120));

  return {
    sessao: async () => (logado ? { user: { email: "demo@exemplo.com" } } : null),
    entrar: async () => { logado = true; },
    sair: async () => { logado = false; },
    meuNome: async () => "Demonstração",
    contas: () => espera(contas),
    categorias: () => espera(categorias),
    lancamentosDoMes: (mes) => espera(lancs.filter((l) => l.status !== "cancelado" && mesRef(l) === mes)
      .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id)),
    saldos: (d) => espera(contas.filter((c) => saldoInicial[c.id]).map((c) => {
      const s = saldoInicial[c.id];
      const mov = lancs.filter((l) => l.conta_id === c.id && l.status === "confirmado"
        && l.data > s.data && l.data <= d).reduce((t, l) => t + l.valor_centavos, 0);
      return { conta_id: c.id, nome: c.nome, saldo_centavos: s.valor + mov };
    })),
    evolucao: (ate) => {
      const meses = new Map();
      for (const l of lancs) {
        const m = mesRef(l);
        if (l.status === "cancelado" || transf.has(l.categoria_id) || m > ate) continue;
        const x = meses.get(m) ?? { mes: m, receitas: 0, despesas: 0 };
        if (l.valor_centavos > 0) x.receitas += l.valor_centavos; else x.despesas -= l.valor_centavos;
        meses.set(m, x);
      }
      return espera([...meses.values()].sort((a, b) => b.mes.localeCompare(a.mes)).slice(0, 6));
    },
    faturasFuturas: (mes) => espera(lancs.filter((l) => l.status === "pendente" && l.fatura && l.fatura > mes)
      .map(({ fatura, valor_centavos }) => ({ fatura, valor_centavos }))),
    criarCategoria: async (nome) => {
      const c = { id: categorias.length + 1, nome, transferencia: 0 };
      categorias.push(c);
      return c;
    },
    inserirLancamentos: async (linhas) => {
      for (const l of linhas) lancs.push({ ...l, id: proximoId++ });
    },
  };
}
