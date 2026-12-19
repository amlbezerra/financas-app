// Todas as leituras e gravações no Supabase. As telas só falam com este arquivo.
import * as L from "./logica.js";

const LOTE = 200;
const COLS_LANC = "id, data, valor_centavos, conta_id, categoria_id, descricao, fatura, parcela, total_parcelas, status, origem, autor";

export function criarApi(sb) {
  const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  const contar = async (q) => { const { count, error } = await q; if (error) throw new Error(error.message); return count ?? 0; };

  const api = {
    // ------------------------------------------------ sessão
    async sessao() { return (await sb.auth.getSession()).data.session; },
    async entrar(email, senha) {
      const { error } = await sb.auth.signInWithPassword({ email, password: senha });
      if (error) throw new Error(/invalid login/i.test(error.message) ? "E-mail ou senha incorretos." : error.message);
    },
    sair: () => sb.auth.signOut(),
    async meuNome() { return ok(await sb.from("membros").select("nome").maybeSingle())?.nome ?? null; },

    // ------------------------------------------------ cadastros
    contas: async () => ok(await sb.from("contas")
      .select("id, nome, tipo, dia_fechamento, saldo_inicial_centavos, saldo_inicial_data").order("nome")),
    categorias: async () => ok(await sb.from("categorias").select("id, nome, transferencia").order("nome")),
    regras: async () => ok(await sb.from("regras_categoria").select("id, padrao, categoria_id").order("padrao")),

    async criarConta({ nome, tipo, dia_fechamento }) {
      if (!nome.trim()) throw new Error("Informe o nome da conta.");
      if (tipo === "cartao" && !dia_fechamento) throw new Error("Cartão precisa do dia de fechamento.");
      ok(await sb.from("contas").insert({ nome: nome.trim(), tipo, dia_fechamento: tipo === "cartao" ? dia_fechamento : null }));
    },
    async definirSaldoInicial(contaId, data, centavos, soSeMaisAntigo = false) {
      if (soSeMaisAntigo) {
        const c = ok(await sb.from("contas").select("saldo_inicial_data").eq("id", contaId).single());
        if (c.saldo_inicial_data && c.saldo_inicial_data <= data) return false;
      }
      ok(await sb.from("contas").update({ saldo_inicial_centavos: centavos, saldo_inicial_data: data }).eq("id", contaId));
      return true;
    },
    async criarCategoria(nome) {
      nome = nome.trim();
      if (!nome) throw new Error("Digite o nome da categoria.");
      const existe = ok(await sb.from("categorias").select("id, nome, transferencia").eq("nome", nome));
      if (existe.length) return existe[0];
      return ok(await sb.from("categorias").insert({ nome }).select("id, nome, transferencia").single());
    },
    async criarRegra(padrao, categoriaId) {
      ok(await sb.from("regras_categoria").upsert({ padrao: padrao.trim().toUpperCase(), categoria_id: categoriaId },
        { onConflict: "padrao" }));
    },
    removerRegra: async (id) => ok(await sb.from("regras_categoria").delete().eq("id", id)),
    async lerAjuste(chave, padrao = null) {
      return ok(await sb.from("ajustes").select("valor").eq("chave", chave).maybeSingle())?.valor ?? padrao;
    },
    gravarAjuste: async (chave, valor) => ok(await sb.from("ajustes").upsert({ chave, valor: String(valor) }, { onConflict: "chave" })),

    // ------------------------------------------------ lançamentos
    lancamentosDoMes: async (mes) => ok(await sb.from("lancamentos").select(COLS_LANC)
      .neq("status", "cancelado").or(L.filtroMes(mes))
      .order("data", { ascending: false }).order("id", { ascending: false })),
    lancamentosPeriodo: async (ini, fim) => ok(await sb.from("lancamentos").select(COLS_LANC)
      .neq("status", "cancelado").gte("data", ini).lte("data", fim)
      .order("data", { ascending: false }).order("id", { ascending: false })),
    saldos: async (dia) => ok(await sb.rpc("saldo_contas", { dia })),
    evolucao: async (ate, qtd = 6) => ok(await sb.rpc("evolucao_mensal", { ate, qtd })),
    faturasFuturas: async (mes) => ok(await sb.from("lancamentos")
      .select("fatura, valor_centavos").eq("status", "pendente").gt("fatura", mes)),
    inserirLancamentos: async (linhas) => ok(await sb.from("lancamentos").insert(linhas)),
    lancamento: async (id) => ok(await sb.from("lancamentos").select(COLS_LANC + ", compra_id").eq("id", id).maybeSingle()),
    atualizarLancamento: async (id, campos) => ok(await sb.from("lancamentos").update(campos).eq("id", id)),
    parcelasPendentes: async (compraId) => ok(await sb.from("lancamentos").select("id, parcela")
      .eq("compra_id", compraId).eq("status", "pendente").eq("origem", "manual").order("parcela")),
    /** Lançamentos à mão, a confirmar, iguais a um que veio do extrato (mesma conta e valor, datas próximas). */
    pendentesIguais: async (l) => ok(await sb.from("lancamentos").select(COLS_LANC)
      .eq("conta_id", l.conta_id).eq("valor_centavos", l.valor_centavos).eq("status", "pendente").eq("origem", "manual")
      .gte("data", L.somarDias(l.data, -35)).lte("data", L.somarDias(l.data, 35)).neq("id", l.id)),
    /** Gastos do extrato, sem categoria, que podem ser o pagamento de um item do orçamento. */
    async possiveisPagamentos(mes, previsto, contas, receita = false) {
      const tipo = new Map(contas.map((c) => [c.id, c.tipo]));
      const margem = Math.max(Math.round(previsto * 0.15), 1000);
      const sinal = receita ? 1 : -1;
      return (await api.lancamentosDoMes(mes))
        .filter((l) => l.status === "confirmado" && l.categoria_id == null && l.valor_centavos * sinal > 0
          && tipo.get(l.conta_id) === "corrente" && Math.abs(Math.abs(l.valor_centavos) - previsto) <= margem)
        .sort((a, b) => Math.abs(Math.abs(a.valor_centavos) - previsto) - Math.abs(Math.abs(b.valor_centavos) - previsto));
    },
    /** Só apaga o que foi lançado à mão e ainda não bateu com o extrato. */
    excluirLancamentos: async (ids) => ok(await sb.from("lancamentos").delete()
      .in("id", [].concat(ids)).eq("status", "pendente").eq("origem", "manual")),
    definirCategoria: async (ids, categoriaId) => ok(await sb.from("lancamentos")
      .update({ categoria_id: categoriaId }).in("id", [].concat(ids))),
    cancelarLancamento: async (id) => ok(await sb.from("lancamentos")
      .update({ status: "cancelado" }).eq("id", id).eq("status", "pendente")),

    // ------------------------------------------------ revisar
    semCategoria: async () => ok(await sb.from("lancamentos").select(COLS_LANC)
      .is("categoria_id", null).eq("status", "confirmado")
      .order("data", { ascending: false }).order("id", { ascending: false }).limit(300)),
    async contarRevisar() {
      const [a, b] = await Promise.all([
        contar(sb.from("extrato_linhas").select("id", { count: "exact", head: true }).eq("situacao", "revisao")),
        contar(sb.from("lancamentos").select("id", { count: "exact", head: true })
          .is("categoria_id", null).eq("status", "confirmado")),
      ]);
      return a + b;
    },
    async linhasEmRevisao() {
      const linhas = ok(await sb.from("extrato_linhas").select("*").eq("situacao", "revisao").order("data").order("id"));
      if (!linhas.length) return [];
      const pend = await pendentes();
      return linhas.map((linha) => {
        const ids = new Set(L.candidatosDe(linha, pend));
        return { linha, candidatos: pend.filter((p) => ids.has(p.id)) };
      });
    },
    async resolverRevisao(linha, lancamentoId) {
      if (lancamentoId == null) return incluirComoNovo(linha, await api.regras());
      const p = ok(await sb.from("lancamentos").select("status").eq("id", lancamentoId).single());
      if (p.status !== "pendente") throw new Error("Esse lançamento já foi confirmado por outra linha.");
      await vincular(linha.id, lancamentoId);
    },
    async pendentesSemExtrato(dias = 7) {
      const [pend, contas] = await Promise.all([pendentes(), api.contas()]);
      const limite = L.somarDias(L.hojeISO(), -dias);
      const ultimaFatura = new Map();
      for (const c of contas.filter((x) => x.tipo === "cartao")) {
        const r = ok(await sb.from("extrato_linhas").select("fatura").eq("conta_id", c.id)
          .not("fatura", "is", null).order("fatura", { ascending: false }).limit(1));
        if (r.length) ultimaFatura.set(c.id, r[0].fatura);
      }
      const tipo = new Map(contas.map((c) => [c.id, c.tipo]));
      return pend.filter((p) => tipo.get(p.conta_id) === "corrente" ? p.data < limite
        : ultimaFatura.has(p.conta_id) && p.fatura && p.fatura < ultimaFatura.get(p.conta_id))
        .sort((a, b) => a.data.localeCompare(b.data));
    },
    /** Cria a regra e aplica nos lançamentos sem categoria que têm o texto. Devolve quantos mudaram. */
    async aplicarRegra(padrao, categoriaId) {
      await api.criarRegra(padrao, categoriaId);
      const alvo = (await api.semCategoria()).filter((l) => (l.descricao ?? "").toUpperCase().includes(padrao.trim().toUpperCase()));
      if (alvo.length) await api.definirCategoria(alvo.map((l) => l.id), categoriaId);
      return alvo.length;
    },

    // ------------------------------------------------ importação e conciliação
    /** Grava as linhas do arquivo; as repetidas (mesmo id do banco) são ignoradas. */
    async registrarLinhas(contaId, linhas, fatura) {
      const lote = crypto.randomUUID().replace(/-/g, "");
      let novas = 0;
      for (let i = 0; i < linhas.length; i += LOTE) {
        const bloco = linhas.slice(i, i + LOTE).map((l) => ({
          conta_id: contaId, id_externo: String(l.id_externo), data: l.data,
          valor_centavos: l.valor_centavos, descricao: (l.descricao ?? "").trim(), fatura: fatura ?? null, lote,
        }));
        novas += ok(await sb.from("extrato_linhas")
          .upsert(bloco, { onConflict: "conta_id,id_externo", ignoreDuplicates: true }).select("id")).length;
      }
      return novas;
    },
    async conciliar() {
      const linhas = ok(await sb.from("extrato_linhas").select("*").in("situacao", ["nova", "revisao"])
        .order("data").order("id"));
      const [pend, regras] = await Promise.all([pendentes(), api.regras()]);
      const res = { conciliadas: 0, novas: 0, revisao: 0 };
      for (const p of L.planejarConciliacao(linhas, pend)) {
        if (p.acao === "vincular") { await vincular(p.linha.id, p.lancamentoId); res.conciliadas++; }
        else if (p.acao === "revisao") {
          ok(await sb.from("extrato_linhas").update({ situacao: "revisao" }).eq("id", p.linha.id));
          res.revisao++;
        } else { await incluirComoNovo(p.linha, regras); res.novas++; }
      }
      return res;
    },
    async importacoes() {
      const linhas = ok(await sb.from("extrato_linhas").select("lote, conta_id, importado_em, valor_centavos")
        .order("importado_em", { ascending: false }).limit(1000));
      const grupos = new Map();
      for (const l of linhas) {
        const chave = l.lote ?? `antigo:${l.conta_id}:${(l.importado_em ?? "").slice(0, 10)}`;
        const g = grupos.get(chave) ?? { lote: chave, conta_id: l.conta_id, quando: l.importado_em, linhas: 0, entradas: 0, saidas: 0 };
        g.linhas++;
        if (l.valor_centavos > 0) g.entradas += l.valor_centavos; else g.saidas -= l.valor_centavos;
        if (l.importado_em < g.quando) g.quando = l.importado_em;
        grupos.set(chave, g);
      }
      return [...grupos.values()].slice(0, 10);
    },
    async desfazerImportacao(lote) {
      let q = sb.from("extrato_linhas").select("id, situacao, lancamento_id");
      if (lote.startsWith("antigo:")) {
        const [, contaId, dia] = lote.split(":");
        q = q.is("lote", null).eq("conta_id", Number(contaId)).gte("importado_em", dia).lt("importado_em", L.somarDias(dia, 1));
      } else q = q.eq("lote", lote);
      const linhas = ok(await q);
      const criados = linhas.filter((l) => l.situacao === "incluida" && l.lancamento_id).map((l) => l.lancamento_id);
      const confirmados = linhas.filter((l) => l.situacao === "conciliada" && l.lancamento_id).map((l) => l.lancamento_id);
      for (let i = 0; i < linhas.length; i += LOTE) {
        ok(await sb.from("extrato_linhas").delete().in("id", linhas.slice(i, i + LOTE).map((l) => l.id)));
      }
      for (let i = 0; i < criados.length; i += LOTE) {
        ok(await sb.from("lancamentos").delete().in("id", criados.slice(i, i + LOTE)).eq("origem", "importado"));
      }
      if (confirmados.length) ok(await sb.from("lancamentos").update({ status: "pendente" }).in("id", confirmados));
      return linhas.length;
    },

    // ------------------------------------------------ orçamento
    async semearOrcamento() {
      if (await api.lerAjuste("orcamento_semeado")) return false;
      let ordem = 0;
      for (const [nome, cat, papel, variavel] of L.ITENS_PADRAO) {
        const categoria = cat ? await api.criarCategoria(cat) : null;
        ok(await sb.from("orcamento").insert({ nome, categoria_id: categoria?.id ?? null, papel,
          variavel: variavel ? 1 : 0, ordem: ordem++ }));
      }
      const pf = await api.criarCategoria("Pagamento de fatura");
      ok(await sb.from("categorias").update({ transferencia: 1 }).eq("id", pf.id));
      await api.gravarAjuste("orcamento_semeado", "1");
      return true;
    },
    // "*" para funcionar também antes de existir a coluna "tipo" (receitas)
    itensOrcamento: async () => ok(await sb.from("orcamento").select("*").eq("ativo", 1).order("ordem").order("id")),
    async ajustesOrcamentoPeriodo(ini, fim) {
      const r = ok(await sb.from("orcamento_mes").select("item_id, mes, valor_centavos").gte("mes", ini).lte("mes", fim));
      const porMes = new Map();
      for (const x of r) {
        if (!porMes.has(x.mes)) porMes.set(x.mes, new Map());
        porMes.get(x.mes).set(x.item_id, x.valor_centavos);
      }
      return porMes;
    },
    /** Cria o item "Salário" uma vez. Devolve null se o banco ainda não tem a coluna de receitas. */
    async semearReceitas(itens) {
      if (itens.length && !("tipo" in itens[0])) return null;
      if (await api.lerAjuste("receitas_semeadas")) return false;
      if (!itens.some(L.ehReceita)) {
        const cat = await api.criarCategoria("Salário");
        await api.salvarItem({ nome: "Salário", categoria_id: cat.id, tipo: "receita", previsto_centavos: 0 });
      }
      await api.gravarAjuste("receitas_semeadas", "1");
      return true;
    },
    async ajustesOrcamento(mes) {
      const r = ok(await sb.from("orcamento_mes").select("item_id, valor_centavos").eq("mes", mes));
      return new Map(r.map((x) => [x.item_id, x.valor_centavos]));
    },
    async salvarItem(item) {
      const dados = { nome: item.nome, dia_vencimento: item.dia_vencimento || null };
      if (item.previsto_centavos !== undefined) dados.previsto_centavos = item.previsto_centavos;
      if (item.papel === "normal" || !item.id) {
        Object.assign(dados, { categoria_id: item.categoria_id, variavel: item.variavel ? 1 : 0 });
      }
      if (item.id) return ok(await sb.from("orcamento").update(dados).eq("id", item.id));
      const max = ok(await sb.from("orcamento").select("ordem").order("ordem", { ascending: false }).limit(1));
      if (item.tipo === "receita") dados.tipo = "receita";
      return ok(await sb.from("orcamento").insert({ previsto_centavos: 0, ...dados, papel: "normal",
        ordem: (max[0]?.ordem ?? 0) + 1 }).select("id, previsto_centavos").single());
    },
    /**
     * Define o previsto de um item a partir de um mês, sem mexer nos meses anteriores.
     * emDiante = false: vale só para `mes`. emDiante = true: vale para `mes` e os seguintes
     * (os meses anteriores ficam com o valor que tinham).
     */
    async definirPrevisto(item, mes, centavos, emDiante) {
      const padrao = item.previsto_centavos ?? 0;
      if (!emDiante) return api.salvarPrevistoMes(item.id, mes, centavos === padrao ? null : centavos);
      if (centavos !== padrao) {
        const r = ok(await sb.from("lancamentos").select("data").order("data").limit(1));
        const ini = r[0]?.data.slice(0, 7);
        if (ini && ini < mes) {
          const ja = new Set(ok(await sb.from("orcamento_mes").select("mes").eq("item_id", item.id)
            .gte("mes", ini).lt("mes", mes)).map((x) => x.mes));
          const congelar = [];
          for (let m = ini; m < mes; m = L.somarMeses(m, 1)) {
            if (!ja.has(m)) congelar.push({ item_id: item.id, mes: m, valor_centavos: padrao });
          }
          if (congelar.length) ok(await sb.from("orcamento_mes").insert(congelar));
        }
        ok(await sb.from("orcamento").update({ previsto_centavos: centavos }).eq("id", item.id));
      }
      return api.salvarPrevistoMes(item.id, mes, null);
    },
    removerItem: async (id) => ok(await sb.from("orcamento").update({ ativo: 0 }).eq("id", id)),
    async salvarPrevistoMes(itemId, mes, centavos) {
      if (centavos == null) {
        return ok(await sb.from("orcamento_mes").delete().eq("item_id", itemId).eq("mes", mes));
      }
      return ok(await sb.from("orcamento_mes").upsert({ item_id: itemId, mes, valor_centavos: centavos },
        { onConflict: "item_id,mes" }));
    },
  };

  // ------------------------------------------------ auxiliares internos
  async function pendentes() {
    return ok(await sb.from("lancamentos").select(COLS_LANC).eq("status", "pendente"));
  }
  async function vincular(linhaId, lancamentoId) {
    ok(await sb.from("lancamentos").update({ status: "confirmado" }).eq("id", lancamentoId));
    ok(await sb.from("extrato_linhas").update({ situacao: "conciliada", lancamento_id: lancamentoId }).eq("id", linhaId));
  }
  let catFatura = null, tiposConta = null;
  /** Id da categoria "Pagamento de fatura" (criada e marcada como transferência se faltar). */
  async function categoriaFatura() {
    if (catFatura) return catFatura;
    const c = await api.criarCategoria("Pagamento de fatura");
    if (!c.transferencia) ok(await sb.from("categorias").update({ transferencia: 1 }).eq("id", c.id));
    return (catFatura = c.id);
  }
  async function tipoDaConta(id) {
    if (!tiposConta) tiposConta = new Map((await api.contas()).map((c) => [c.id, c.tipo]));
    return tiposConta.get(id);
  }
  let catInvest = null;
  /** Id da categoria "Investimento" (criada se faltar). */
  async function categoriaInvestimento() {
    return catInvest ?? (catInvest = (await api.criarCategoria("Investimento")).id);
  }
  async function categoriaDaLinha(linha, regras) {
    const tipo = await tipoDaConta(linha.conta_id);
    if (L.ehPagamentoFatura(linha.descricao, linha.valor_centavos, tipo)) return categoriaFatura();
    const pelaRegra = L.sugerirCategoria(linha.descricao, regras);
    if (pelaRegra == null && L.ehInvestimento(linha.descricao, tipo)) return categoriaInvestimento();
    return pelaRegra;
  }
  /** Aplicações e resgates já importados, ainda sem categoria, vão para "Investimento". */
  api.corrigirInvestimentos = async () => {
    const tipo = new Map((await api.contas()).map((c) => [c.id, c.tipo]));
    const r = ok(await sb.from("lancamentos").select("id, descricao, conta_id")
      .is("categoria_id", null).eq("origem", "importado"));
    const ids = r.filter((l) => L.ehInvestimento(l.descricao, tipo.get(l.conta_id))).map((l) => l.id);
    if (!ids.length) return 0;
    const cat = await categoriaInvestimento();
    for (let i = 0; i < ids.length; i += LOTE) {
      ok(await sb.from("lancamentos").update({ categoria_id: cat }).in("id", ids.slice(i, i + LOTE)));
    }
    return ids.length;
  };
  /** Item "Investir" no orçamento, uma vez. */
  api.semearInvestimento = async () => {
    if (await api.lerAjuste("investimento_semeado")) return false;
    const cat = await categoriaInvestimento();
    const existe = ok(await sb.from("orcamento").select("id").eq("categoria_id", cat).eq("ativo", 1));
    if (!existe.length) {
      ok(await sb.from("orcamento").insert({ nome: "Investir", categoria_id: cat, papel: "normal", variavel: 1, ordem: 90 }));
    }
    await api.gravarAjuste("investimento_semeado", "1");
    return !existe.length;
  };

  // ------------------------------------------------ investimentos
  /** Posições gravadas; null se a tabela ainda não foi criada no banco. */
  api.posicoes = async () => {
    const r = await sb.from("investimento_posicoes").select("*").order("data", { ascending: false }).limit(500);
    if (r.error) {
      if (/investimento_posicoes|does not exist|schema cache/i.test(r.error.message)) return null;
      throw new Error(r.error.message);
    }
    return r.data;
  };
  /** Grava a posição de uma instituição num dia (substitui o que ela tinha nesse dia). */
  api.salvarPosicao = async (instituicao, data, inicio, ativos) => {
    await api.excluirPosicao(instituicao, data);
    if (!ativos.length) return;
    ok(await sb.from("investimento_posicoes").insert(ativos.map((a) => ({
      ...a, ativo: L.comInstituicao(instituicao, L.nomeDoAtivo(a.ativo)), data, inicio }))));
  };
  api.excluirPosicao = async (instituicao, data) => {
    const r = ok(await sb.from("investimento_posicoes").select("id, ativo").eq("data", data));
    const ids = r.filter((p) => L.instituicaoDe(p.ativo) === instituicao).map((p) => p.id);
    if (ids.length) ok(await sb.from("investimento_posicoes").delete().in("id", ids));
  };
  /** Lançamentos na categoria "Investimento" (aplicações e resgates) a partir de uma data. */
  api.movimentosInvestimento = async (desde) => {
    const cat = (await api.categorias()).find((c) => c.nome === "Investimento");
    if (!cat) return [];
    return ok(await sb.from("lancamentos").select("id, data, valor_centavos, descricao, conta_id, status, categoria_id, fatura, parcela, total_parcelas")
      .eq("categoria_id", cat.id).neq("status", "cancelado").gte("data", desde).order("data", { ascending: false }));
  };
  /** Acerta lançamentos já importados: pagamento de fatura que entrou como receita ou sem categoria. */
  api.corrigirPagamentosFatura = async () => {
    tiposConta = null;
    const contas = await api.contas();
    const tipo = new Map(contas.map((c) => [c.id, c.tipo]));
    const transf = new Set((await api.categorias()).filter((c) => c.transferencia).map((c) => c.id));
    const cartoes = contas.filter((c) => c.tipo === "cartao").map((c) => c.id);
    const ids = [];
    if (cartoes.length) {
      const r = ok(await sb.from("lancamentos").select("id, descricao, valor_centavos, conta_id, categoria_id")
        .in("conta_id", cartoes).gt("valor_centavos", 0));
      for (const l of r) if (!transf.has(l.categoria_id) && L.ehPagamentoFatura(l.descricao, l.valor_centavos, "cartao")) ids.push(l.id);
    }
    const r2 = ok(await sb.from("lancamentos").select("id, descricao, valor_centavos, conta_id")
      .is("categoria_id", null).eq("origem", "importado").lt("valor_centavos", 0));
    for (const l of r2) if (tipo.get(l.conta_id) !== "cartao" && L.ehPagamentoFatura(l.descricao, l.valor_centavos, tipo.get(l.conta_id))) ids.push(l.id);
    if (!ids.length) return 0;
    const cat = await categoriaFatura();
    for (let i = 0; i < ids.length; i += LOTE) {
      ok(await sb.from("lancamentos").update({ categoria_id: cat }).in("id", ids.slice(i, i + LOTE)));
    }
    return ids.length;
  };

  async function incluirComoNovo(linha, regras) {
    const novo = ok(await sb.from("lancamentos").insert({
      data: linha.data, valor_centavos: linha.valor_centavos, conta_id: linha.conta_id,
      categoria_id: await categoriaDaLinha(linha, regras), descricao: linha.descricao,
      fatura: linha.fatura, status: "confirmado", origem: "importado",
    }).select("id").single());
    ok(await sb.from("extrato_linhas").update({ situacao: "incluida", lancamento_id: novo.id }).eq("id", linha.id));
  }

  return api;
}
