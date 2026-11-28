import * as L from "./logica.js";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const app = document.getElementById("app");
const hoje = () => L.hojeISO();
const mesAtual = () => L.mesDe(hoje());

const estado = {
  mes: mesAtual(), nome: null, email: "", contas: [], categorias: new Map(),
  dados: null, carregadoEm: 0, limiteMov: 40, carregando: null,
};
let api;

// ---------------------------------------------------------------- utilidades
const esc = (t) => String(t ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function guardar(chave, valor) {
  try { localStorage.setItem("fc:" + chave, JSON.stringify(valor)); } catch { /* sem espaço ou bloqueado */ }
}
function lembrar(chave) {
  try { return JSON.parse(localStorage.getItem("fc:" + chave)); } catch { return null; }
}

let tempoToast;
function aviso(texto) {
  const t = document.getElementById("toast");
  t.textContent = texto;
  t.classList.add("visivel");
  clearTimeout(tempoToast);
  tempoToast = setTimeout(() => t.classList.remove("visivel"), 2800);
}

// ---------------------------------------------------------------- dados (Supabase)
function criarApiSupabase(sb) {
  const ok = ({ data, error }) => { if (error) throw error; return data; };
  return {
    async sessao() {
      const { data } = await sb.auth.getSession();
      return data.session;
    },
    async entrar(email, senha) {
      const { error } = await sb.auth.signInWithPassword({ email, password: senha });
      if (error) {
        throw new Error(/invalid login/i.test(error.message)
          ? "E-mail ou senha incorretos." : error.message);
      }
    },
    sair: () => sb.auth.signOut(),
    async meuNome() {
      const d = ok(await sb.from("membros").select("nome").maybeSingle());
      return d?.nome ?? null;
    },
    contas: async () => ok(await sb.from("contas")
      .select("id, nome, tipo, dia_fechamento").order("nome")),
    categorias: async () => ok(await sb.from("categorias")
      .select("id, nome, transferencia").order("nome")),
    lancamentosDoMes: async (mes) => ok(await sb.from("lancamentos")
      .select("id, data, valor_centavos, conta_id, categoria_id, descricao, parcela, total_parcelas, status")
      .neq("status", "cancelado").or(L.filtroMes(mes))
      .order("data", { ascending: false }).order("id", { ascending: false })),
    saldos: async (dia) => ok(await sb.rpc("saldo_contas", { dia })),
    evolucao: async (ate) => ok(await sb.rpc("evolucao_mensal", { ate, qtd: 6 })),
    faturasFuturas: async (mes) => ok(await sb.from("lancamentos")
      .select("fatura, valor_centavos").eq("status", "pendente").gt("fatura", mes)),
    async criarCategoria(nome) {
      const existe = ok(await sb.from("categorias").select("id, nome, transferencia").eq("nome", nome));
      if (existe.length) return existe[0];
      return ok(await sb.from("categorias").insert({ nome }).select("id, nome, transferencia").single());
    },
    inserirLancamentos: async (linhas) => ok(await sb.from("lancamentos").insert(linhas)),
  };
}

// ---------------------------------------------------------------- carregar
async function carregar(mes = estado.mes) {
  estado.mes = mes;
  const emCache = lembrar("mes:" + mes);
  if (emCache) { estado.dados = emCache; desenhar(); }
  else if (!estado.dados || estado.dados.mes !== mes) { estado.dados = null; desenhar(); }

  const pedido = (async () => {
    const anterior = L.fimDoMes(L.somarMeses(mes, -1));
    const fim = L.fimDoMes(mes) < hoje() ? L.fimDoMes(mes) : hoje();
    const [contas, categorias, lancamentos, saldoFim, saldoIni, evolucao, futuras] =
      await Promise.all([api.contas(), api.categorias(), api.lancamentosDoMes(mes),
        api.saldos(fim), api.saldos(anterior), api.evolucao(mes), api.faturasFuturas(mes)]);
    return { mes, contas, categorias, lancamentos, saldoFim, saldoIni, evolucao, futuras };
  })();
  estado.carregando = pedido;

  try {
    const dados = await pedido;
    if (estado.carregando !== pedido) return;      // trocou de mês no meio
    estado.dados = dados;
    estado.carregadoEm = Date.now();
    guardar("mes:" + mes, dados);
    desenhar();
  } catch (e) {
    if (estado.carregando !== pedido) return;
    console.error(e);
    aviso(estado.dados ? "Sem conexão. Mostrando os últimos dados." : "Não consegui carregar os dados.");
    if (!estado.dados) desenhar(e);
  }
}

function aplicarCadastros(d) {
  estado.contas = d.contas;
  estado.categorias = new Map(d.categorias.map((c) => [c.id, c]));
}

// ---------------------------------------------------------------- tela inicial
function desenhar(erro) {
  const d = estado.dados;
  const proximoBloqueado = estado.mes >= L.somarMeses(mesAtual(), 1);
  const nomeMes = L.nomeMes(estado.mes);
  const inicial = (estado.nome || "?").trim().charAt(0).toUpperCase();

  let corpo;
  if (erro && !d) {
    corpo = `<p class="vazio">Não consegui carregar os dados. Confira a internet e toque em
             <b>Atualizar</b> no menu.</p>`;
  } else if (!d) {
    corpo = `<p class="vazio">Carregando ${esc(nomeMes)}…</p>`;
  } else {
    aplicarCadastros(d);
    corpo = conteudoDoMes(d);
  }

  app.innerHTML = `
    <header class="topo">
      <span></span>
      <div class="mes">
        <button class="seta" data-acao="mes-ant" aria-label="Mês anterior">‹</button>
        <h1>${esc(nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1))}</h1>
        <button class="seta" data-acao="mes-prox" aria-label="Próximo mês"
                ${proximoBloqueado ? "disabled" : ""}>›</button>
      </div>
      <button class="avatar" data-acao="menu" aria-label="Menu" aria-haspopup="true">${esc(inicial)}</button>
    </header>
    <main>${corpo}</main>
    <button class="fab" data-acao="lancar"><b>+</b> Lançar</button>`;
}

function conteudoDoMes(d) {
  const r = L.resumoMes(d.lancamentos, estado.categorias);
  const temSaldo = d.saldoFim.length > 0;
  const soma = (lista) => lista.reduce((s, x) => s + Number(x.saldo_centavos), 0);

  const topo = temSaldo
    ? `<div class="hero-rotulo">Saldo nas contas</div>
       <div class="hero-valor">${L.brl(soma(d.saldoFim))}</div>
       <div class="hero-sub">O mês começou com ${L.brl(soma(d.saldoIni))}</div>`
    : `<div class="hero-rotulo">Resultado do mês</div>
       <div class="hero-valor">${L.brl(r.resultado)}</div>
       <div class="hero-sub">O saldo aparece depois de importar um extrato da conta</div>`;
  const chips = d.saldoFim.length > 1
    ? `<div class="hero-contas">${d.saldoFim.map((s) =>
        `<span>${esc(s.nome)}: ${L.brl(Number(s.saldo_centavos))}</span>`).join("")}</div>` : "";

  return `
    <div class="hero">${topo}
      <div class="hero-grade">
        <div><span>Entrou</span><b>${L.brl(r.receitas)}</b></div>
        <div><span>Saiu</span><b>${L.brl(r.despesas)}</b></div>
        <div><span>Sobrou</span><b class="${r.resultado < 0 ? "neg" : ""}">${L.brl(r.resultado)}</b></div>
      </div>${chips}
    </div>
    ${r.pendentes ? `<div class="aviso"><i></i>${r.pendentes} lançamento${r.pendentes > 1 ? "s" : ""}
      a confirmar quando o extrato chegar</div>` : ""}
    <section><h2>Para onde foi o dinheiro</h2>${blocoCategorias(r)}</section>
    <section><h2>Mês a mês</h2>${blocoEvolucao(d.evolucao)}</section>
    ${blocoFaturas(d.futuras)}
    <section><h2>Movimentações</h2>${blocoMovimentos(d.lancamentos)}</section>`;
}

function blocoCategorias(r) {
  if (!r.porCategoria.length) return `<p class="vazio">Nenhuma despesa neste mês.</p>`;
  const maior = r.porCategoria[0].valor;
  return r.porCategoria.map((c) => {
    const cor = L.corCategoria(c.nome);
    return `<div class="cat">
      <span class="ico" style="background:${cor}22">${L.icone(c.nome)}</span>
      <span class="cat-nome">${esc(c.nome)}</span>
      <span class="cat-val">${L.brl(c.valor)}</span>
      <span class="cat-barra"><i style="width:${(c.valor / maior * 100).toFixed(1)}%;background:${cor}"></i></span>
      <span class="cat-pct">${Math.round(c.valor / r.despesas * 100)}%</span>
    </div>`;
  }).join("");
}

function blocoEvolucao(ev) {
  if (!ev.length) return `<p class="vazio">O gráfico aparece com os primeiros lançamentos.</p>`;
  const meses = [...ev].sort((a, b) => a.mes.localeCompare(b.mes));
  const maior = Math.max(...meses.flatMap((m) => [Number(m.receitas), Number(m.despesas)]), 1);
  const altura = (v) => `${Math.max(Number(v) / maior * 100, 1.5).toFixed(1)}%`;
  return `<div class="barras">${meses.map((m) => `
      <button class="barra-mes" data-acao="ir-mes" data-mes="${esc(m.mes)}"
              aria-current="${m.mes === estado.mes}"
              aria-label="${esc(L.nomeMes(m.mes))}: entrou ${L.brl(Number(m.receitas))}, saiu ${L.brl(Number(m.despesas))}">
        <span class="barra-par">
          <i style="height:${altura(m.receitas)};background:var(--entrada)"></i>
          <i style="height:${altura(m.despesas)};background:var(--saida)"></i>
        </span>
        <span>${esc(L.nomeMes(m.mes, true).split("/")[0])}</span>
      </button>`).join("")}</div>
    <div class="legenda"><span><i style="background:var(--entrada)"></i>Entrou</span>
      <span><i style="background:var(--saida)"></i>Saiu</span></div>`;
}

function blocoFaturas(futuras) {
  if (!futuras.length) return "";
  const porFatura = new Map();
  for (const f of futuras) porFatura.set(f.fatura, (porFatura.get(f.fatura) ?? 0) - f.valor_centavos);
  const itens = [...porFatura].sort(([a], [b]) => a.localeCompare(b)).slice(0, 6);
  return `<section><h2>Já comprometido no cartão</h2><div class="faturas">${itens.map(([fat, v]) =>
    `<div class="fatura"><span>Fatura de ${esc(L.nomeMes(fat, true))}</span><b>${L.brl(v)}</b></div>`).join("")}
    </div></section>`;
}

function blocoMovimentos(lancamentos) {
  if (!lancamentos.length) {
    return `<p class="vazio">Nada por aqui ainda. Toque em <b>Lançar</b> para registrar um gasto.</p>`;
  }
  const contas = new Map(estado.contas.map((c) => [c.id, c.nome]));
  const visiveis = lancamentos.slice(0, estado.limiteMov);
  const html = L.agruparPorDia(visiveis).map((g) => `
    <div class="dia">${esc(L.rotuloDia(g.data))}</div>
    ${g.itens.map((l) => {
      const cat = estado.categorias.get(l.categoria_id);
      const nomeCat = cat?.nome ?? "Sem categoria";
      const cor = l.valor_centavos > 0 ? "#2F7D5B" : L.corCategoria(nomeCat);
      const meta = [esc(nomeCat), esc(contas.get(l.conta_id) ?? "")];
      if (l.total_parcelas) meta.push(`parcela ${l.parcela}/${l.total_parcelas}`);
      if (l.status === "pendente") meta.push(`<span class="selo">a confirmar</span>`);
      return `<div class="mov">
        <span class="ico" style="background:${cor}1F">${L.icone(nomeCat)}</span>
        <div class="mov-txt"><div class="mov-desc">${esc(l.descricao || nomeCat)}</div>
          <div class="mov-meta">${meta.map((m) => `<span>${m}</span>`).join("")}</div></div>
        <span class="mov-val ${l.valor_centavos > 0 ? "pos" : ""}">${L.brl(l.valor_centavos, { sinal: true })}</span>
      </div>`;
    }).join("")}`).join("");
  const restantes = lancamentos.length - visiveis.length;
  return html + (restantes > 0
    ? `<button class="mais" data-acao="mais">Ver mais ${restantes}</button>` : "");
}

// ---------------------------------------------------------------- menu
function abrirMenu(botao) {
  fecharMenu();
  const m = document.createElement("div");
  m.className = "menu";
  m.innerHTML = `<p>${esc(estado.nome || "")}${estado.email ? `<br>${esc(estado.email)}` : ""}</p>
    <button data-acao="atualizar">Atualizar</button>
    <button data-acao="sair">Sair</button>`;
  document.body.appendChild(m);
  setTimeout(() => document.addEventListener("click", fecharMenu, { once: true }), 0);
  botao.setAttribute("aria-expanded", "true");
}
function fecharMenu() {
  document.querySelector(".menu")?.remove();
  document.querySelector(".avatar")?.setAttribute("aria-expanded", "false");
}

// ---------------------------------------------------------------- lançar
const form = { tipo: "despesa", contaId: null, categoriaId: null, parcelas: 1 };

function abrirLancamento() {
  if (!estado.contas.length) {
    aviso("Cadastre uma conta no app do computador antes de lançar.");
    return;
  }
  const correntes = estado.contas.filter((c) => c.tipo === "corrente");
  form.tipo = "despesa";
  form.contaId = (lembrar("ultima-conta") && estado.contas.some((c) => c.id === lembrar("ultima-conta")))
    ? lembrar("ultima-conta") : (correntes[0] ?? estado.contas[0]).id;
  form.categoriaId = null;
  form.parcelas = 1;

  const camada = document.createElement("div");
  camada.id = "lancamento";
  camada.innerHTML = `
    <div class="veu" data-acao="fechar-folha"></div>
    <div class="folha" role="dialog" aria-modal="true" aria-labelledby="titulo-folha">
      <div class="puxador"></div>
      <div class="folha-topo"><h2 id="titulo-folha">Novo lançamento</h2>
        <button class="fechar" data-acao="fechar-folha" aria-label="Fechar">✕</button></div>
      <div class="tipo" role="group" aria-label="Tipo">
        <button data-acao="tipo" data-valor="despesa" aria-pressed="true">Despesa</button>
        <button data-acao="tipo" data-valor="receita" aria-pressed="false">Receita</button>
      </div>
      <label class="valor"><span>R$</span>
        <input id="f-valor" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Valor"></label>
      <div class="campo"><label for="f-desc">Descrição</label>
        <input id="f-desc" type="text" autocomplete="off" placeholder="Ex.: mercado, farmácia"></div>
      <div class="campo"><span class="rotulo">Conta ou cartão</span>
        <div class="chips uma-linha" id="f-contas"></div></div>
      <div class="campo"><span class="rotulo">Categoria</span>
        <div class="chips" id="f-cats"></div>
        <input id="f-nova" type="text" placeholder="Nome da nova categoria" hidden
               style="margin-top:.5rem" aria-label="Nova categoria"></div>
      <div class="linha2">
        <div class="campo"><label for="f-data">Data</label>
          <input id="f-data" type="date" value="${hoje()}"></div>
        <div class="campo" id="f-parc-campo"><span class="rotulo">Parcelas</span>
          <div class="passo"><button data-acao="parc" data-valor="-1" aria-label="Menos parcelas">−</button>
            <output id="f-parc">1x</output>
            <button data-acao="parc" data-valor="1" aria-label="Mais parcelas">+</button></div></div>
      </div>
      <p class="erro" id="f-erro"></p>
      <button class="salvar" data-acao="salvar">Salvar despesa</button>
    </div>`;
  document.body.appendChild(camada);
  desenharEscolhas();
  requestAnimationFrame(() => camada.classList.add("aberta"));
  setTimeout(() => document.getElementById("f-valor").focus(), 260);
}

function desenharEscolhas() {
  const conta = estado.contas.find((c) => c.id === form.contaId);
  document.getElementById("f-contas").innerHTML = estado.contas.map((c) =>
    `<button class="chip" data-acao="conta" data-valor="${c.id}"
       aria-pressed="${c.id === form.contaId}">${c.tipo === "cartao" ? "💳 " : "🏦 "}${esc(c.nome)}</button>`).join("");
  const cats = [...estado.categorias.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  document.getElementById("f-cats").innerHTML = cats.map((c) =>
    `<button class="chip" data-acao="cat" data-valor="${c.id}"
       aria-pressed="${c.id === form.categoriaId}">${L.icone(c.nome)} ${esc(c.nome)}</button>`).join("")
    + `<button class="chip novo" data-acao="cat-nova" aria-pressed="${form.categoriaId === "nova"}">+ Nova</button>`;
  document.getElementById("f-nova").hidden = form.categoriaId !== "nova";
  document.getElementById("f-parc-campo").style.visibility =
    conta?.tipo === "cartao" && form.tipo === "despesa" ? "visible" : "hidden";
  document.getElementById("f-parc").textContent = `${form.parcelas}x`;
  for (const b of document.querySelectorAll('[data-acao="tipo"]')) {
    b.setAttribute("aria-pressed", String(b.dataset.valor === form.tipo));
  }
  document.querySelector('[data-acao="salvar"]').textContent =
    form.tipo === "despesa" ? "Salvar despesa" : "Salvar receita";
}

function fecharLancamento() {
  const camada = document.getElementById("lancamento");
  if (!camada) return;
  camada.classList.remove("aberta");
  setTimeout(() => camada.remove(), 260);
}

async function salvarLancamento(botao) {
  const erro = document.getElementById("f-erro");
  erro.textContent = "";
  const valor = L.centavosDeTexto(document.getElementById("f-valor").value);
  const data = document.getElementById("f-data").value || hoje();
  const conta = estado.contas.find((c) => c.id === form.contaId);
  const parcelas = conta?.tipo === "cartao" && form.tipo === "despesa" ? form.parcelas : 1;
  if (!(valor > 0)) { erro.textContent = "Informe o valor, por exemplo 85,90."; return; }

  botao.disabled = true;
  botao.textContent = "Salvando…";
  try {
    let categoriaId = form.categoriaId;
    if (categoriaId === "nova") {
      const nome = document.getElementById("f-nova").value.trim();
      if (!nome) throw new Error("Digite o nome da nova categoria.");
      categoriaId = (await api.criarCategoria(nome)).id;
    }
    const linhas = L.montarLancamentos({
      data, valorCentavos: valor, tipo: form.tipo, conta, categoriaId,
      descricao: document.getElementById("f-desc").value.trim(), parcelas,
      autor: estado.nome, compraId: parcelas > 1 ? crypto.randomUUID().replace(/-/g, "") : null,
    });
    await api.inserirLancamentos(linhas);
    guardar("ultima-conta", conta.id);
    fecharLancamento();
    const rotulo = form.tipo === "despesa" ? "Despesa" : "Receita";
    const mesDoLanc = linhas[0].fatura ?? L.mesDe(data);
    aviso(`${rotulo} de ${L.brl(valor)} salva${parcelas > 1 ? ` em ${parcelas}x` : ""}`
      + (mesDoLanc !== estado.mes ? ` (entra em ${L.nomeMes(mesDoLanc, true)})` : ""));
    carregar();
  } catch (e) {
    erro.textContent = e.message || "Não consegui salvar. Tente de novo.";
    botao.disabled = false;
    desenharEscolhas();
  }
}

// ---------------------------------------------------------------- telas de entrada
function telaLogin(mensagem = "") {
  document.getElementById("toast").classList.remove("visivel");
  app.innerHTML = `
    <form class="entrada" id="login">
      <img src="icons/icon-192.png" alt="">
      <h1>Finanças da Casa</h1>
      <p>Entre com seu e-mail e senha.</p>
      <div class="campo"><label for="l-email">E-mail</label>
        <input id="l-email" type="email" autocomplete="username" required
               value="${esc(lembrar("email") || "")}"></div>
      <div class="campo"><label for="l-senha">Senha</label>
        <input id="l-senha" type="password" autocomplete="current-password" required></div>
      <p class="erro" id="l-erro">${esc(mensagem)}</p>
      <button class="salvar" type="submit">Entrar</button>
    </form>`;
  document.getElementById("login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const botao = ev.target.querySelector("button");
    const email = document.getElementById("l-email").value.trim();
    botao.disabled = true;
    botao.textContent = "Entrando…";
    try {
      await api.entrar(email, document.getElementById("l-senha").value);
      guardar("email", email);
      await entrar();
    } catch (e) {
      document.getElementById("l-erro").textContent = e.message;
      botao.disabled = false;
      botao.textContent = "Entrar";
    }
  });
}

function telaSimples(titulo, texto, comSair = false) {
  app.innerHTML = `<div class="entrada"><img src="icons/icon-192.png" alt="">
    <h1>${esc(titulo)}</h1><p>${texto}</p>
    ${comSair ? `<button class="salvar" data-acao="sair">Sair</button>` : ""}</div>`;
}

async function entrar() {
  const sessao = await api.sessao();
  estado.email = sessao?.user?.email ?? "";
  try {
    estado.nome = await api.meuNome();
  } catch (e) {
    console.error(e);
    const cache = lembrar("nome");
    if (!cache) {
      telaSimples("Sem conexão", "Não consegui falar com o banco de dados. Confira a internet e abra o app de novo.");
      return;
    }
    estado.nome = cache;
  }
  if (!estado.nome) {
    telaSimples("Acesso ainda não liberado",
      `O e-mail <b>${esc(estado.email)}</b> entrou, mas não está na lista de membros do app.
       Inclua-o na tabela <code>membros</code> do Supabase.`, true);
    return;
  }
  guardar("nome", estado.nome);
  await carregar(estado.mes);
}

// ---------------------------------------------------------------- eventos
document.addEventListener("click", async (ev) => {
  const alvo = ev.target.closest("[data-acao]");
  if (!alvo) return;
  const { acao, valor } = alvo.dataset;
  switch (acao) {
    case "mes-ant": estado.limiteMov = 40; carregar(L.somarMeses(estado.mes, -1)); break;
    case "mes-prox": estado.limiteMov = 40; carregar(L.somarMeses(estado.mes, 1)); break;
    case "ir-mes": if (alvo.dataset.mes !== estado.mes) { estado.limiteMov = 40; carregar(alvo.dataset.mes); } break;
    case "mais": estado.limiteMov += 60; desenhar(); break;
    case "menu": ev.stopPropagation(); abrirMenu(alvo); break;
    case "atualizar": carregar(); break;
    case "sair":
      await api.sair();
      try { Object.keys(localStorage).filter((k) => k.startsWith("fc:mes:") || k === "fc:nome")
        .forEach((k) => localStorage.removeItem(k)); } catch { /* ok */ }
      estado.dados = null;
      telaLogin();
      break;
    case "lancar": abrirLancamento(); break;
    case "fechar-folha": fecharLancamento(); break;
    case "tipo": form.tipo = valor; desenharEscolhas(); break;
    case "conta": form.contaId = Number(valor); if (form.contaId) desenharEscolhas(); break;
    case "cat": form.categoriaId = form.categoriaId === Number(valor) ? null : Number(valor); desenharEscolhas(); break;
    case "cat-nova":
      form.categoriaId = form.categoriaId === "nova" ? null : "nova";
      desenharEscolhas();
      if (form.categoriaId === "nova") document.getElementById("f-nova").focus();
      break;
    case "parc": form.parcelas = Math.min(48, Math.max(1, form.parcelas + Number(valor))); desenharEscolhas(); break;
    case "salvar": salvarLancamento(alvo); break;
  }
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") { fecharLancamento(); fecharMenu(); }
});

// Ao voltar para o app depois de um tempo, atualiza os números
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && estado.nome && Date.now() - estado.carregadoEm > 60_000) {
    if (estado.mes !== mesAtual() && Date.now() - estado.carregadoEm > 6 * 3600_000) estado.mes = mesAtual();
    carregar();
  }
});

// ---------------------------------------------------------------- início
async function iniciar() {
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  if (new URLSearchParams(location.search).has("demo")) {
    api = (await import("./demo.js")).criarApiDemo();
  } else {
    if (!SUPABASE_KEY || SUPABASE_KEY.startsWith("COLE_")) {
      telaSimples("Falta configurar", "Abra o arquivo <code>config.js</code> e cole a chave do Supabase.");
      return;
    }
    try {
      const { createClient } = await import(SUPABASE_JS);
      api = criarApiSupabase(createClient(SUPABASE_URL, SUPABASE_KEY));
    } catch (e) {
      console.error(e);
      telaSimples("Sem conexão", "Não consegui abrir o app. Confira a internet e tente de novo.");
      return;
    }
  }
  if (await api.sessao()) await entrar();
  else telaLogin();
}

iniciar();
