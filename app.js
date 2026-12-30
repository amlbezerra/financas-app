// Estrutura do app: login, barra de abas, navegação entre telas e dados compartilhados.
import * as L from "./logica.js";
import { ICONE, NOME_APP, SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import { criarApi } from "./dados.js";
import { abrirLancamento } from "./lancar.js";
import { abrirDetalhe } from "./detalhe.js";
import { aviso, esc, esquecer, fecharFolha, folhaAberta, guardar, lembrar, rolarSelecionados } from "./ui.js";
import inicio from "./tela-inicio.js";
import gastos from "./tela-gastos.js";
import orcamento from "./tela-orcamento.js";
import revisar from "./tela-revisar.js";
import mais from "./tela-mais.js";
import importar from "./tela-importar.js";
import config from "./tela-config.js";
import investimentos from "./tela-investimentos.js";

const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const TELAS = { inicio, gastos, orcamento, revisar, mais, importar, config, investimentos };
const ICONES = {
  inicio: '<path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"/>',
  gastos: '<path d="M6 20V11M12 20V5M18 20v-6"/>',
  orcamento: '<rect x="3.5" y="6" width="17" height="13" rx="2.5"/><path d="M3.5 10h17M15.5 14.5h2"/>',
  revisar: '<path d="M5 12.5l4 4L19 7"/>',
  mais: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>',
};
const ABAS = [["inicio", "Início"], ["gastos", "Gastos"], ["orcamento", "Orçamento"], ["revisar", "Revisar"], ["mais", "Mais"]];

const app = document.getElementById("app");
const estado = { mes: L.mesDe(L.hojeISO()), nome: null, email: "", contas: [], contasMap: new Map(),
                 categorias: new Map(), diaInicio: 1, contagem: 0, carregadoEm: 0 };
let api, telaId = "inicio", vez = 0;

const ctx = {
  get api() { return api; },
  estado,
  redesenhar: () => desenhar(),
  recarregar: () => carregar(),
  trocarMes(m) { estado.mes = m; TELAS[telaId].aoTrocarMes?.(); carregar(); },
  recarregarCadastros,
  definirContagem(n) { estado.contagem = n; atualizarBadge(); },
  abrirLancamento: (preset) => abrirLancamento(ctx, preset),
};

// ---------------------------------------------------------------- dados compartilhados
function aplicarCadastros({ contas, categorias, diaInicio }) {
  estado.contas = contas;
  estado.contasMap = new Map(contas.map((c) => [c.id, c]));
  estado.categorias = new Map(categorias.map((c) => [c.id, c]));
  if (diaInicio) estado.diaInicio = Number(diaInicio);
}
async function recarregarCadastros() {
  const [contas, categorias, diaInicio] = await Promise.all([
    api.contas(), api.categorias(), api.lerAjuste("dia_inicio_mes", "1")]);
  aplicarCadastros({ contas, categorias, diaInicio });
  guardar("cadastros", { contas, categorias, diaInicio });
}
async function atualizarContagem() {
  try { estado.contagem = await api.contarRevisar(); atualizarBadge(); } catch { /* sem conexão */ }
}
function atualizarBadge() {
  const b = document.querySelector('.aba[href="#revisar"] .badge');
  if (b) { b.textContent = estado.contagem > 99 ? "99+" : estado.contagem; b.hidden = !estado.contagem; }
}

// ---------------------------------------------------------------- desenho
function cabecalho(tela) {
  if (tela.comMes) {
    const nome = L.nomeMes(estado.mes);
    const bloqueado = estado.mes >= L.somarMeses(L.mesDe(L.hojeISO()), tela.mesesAFrente ?? 1);
    return `<div class="mes">
      <button class="seta" data-acao="mes-ant" aria-label="Mês anterior">‹</button>
      <h1>${esc(nome.charAt(0).toUpperCase() + nome.slice(1))}</h1>
      <button class="seta" data-acao="mes-prox" aria-label="Próximo mês" ${bloqueado ? "disabled" : ""}>›</button></div>`;
  }
  return `<div class="titulo">
    ${tela.voltar ? `<a class="voltar" href="#${tela.voltar}" aria-label="Voltar">‹</a>` : ""}
    <h1>${esc(tela.titulo)}</h1>${tela.botaoTopo ?? ""}</div>`;
}

function desenhar() {
  const tela = TELAS[telaId];
  const abaAtiva = tela.voltar ?? telaId;
  let corpo;
  try { corpo = tela.desenhar(ctx); }
  catch (e) { console.error(e); corpo = `<p class="vazio">Algo deu errado nesta tela: ${esc(e.message)}</p>`; }
  app.innerHTML = `
    <header class="topo">${cabecalho(tela)}</header>
    <main data-tela="${telaId}">${corpo}</main>
    ${tela.comBotaoLancar ? `<button class="fab" data-acao="lancar"><b>+</b> Lançar</button>` : ""}
    <nav class="abas" aria-label="Seções">${ABAS.map(([id, rotulo]) => `
      <a class="aba" href="#${id}" ${id === abaAtiva ? 'aria-current="page"' : ""}>
        <span class="aba-ico"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONES[id]}</svg>
          ${id === "revisar" ? `<span class="badge" ${estado.contagem ? "" : "hidden"}>${estado.contagem > 99 ? "99+" : estado.contagem}</span>` : ""}</span>
        <span>${rotulo}</span></a>`).join("")}</nav>`;
  rolarSelecionados(app);
}

async function carregar() {
  const tela = TELAS[telaId];
  const minha = ++vez;
  desenhar();
  if (!tela.carregar) return;
  try {
    await tela.carregar(ctx);
    estado.carregadoEm = Date.now();
  } catch (e) {
    console.error(e);
    aviso(/fetch|network|Failed/i.test(e.message) ? "Sem conexão. Tente de novo." : `Erro: ${e.message}`);
  }
  if (minha === vez) desenhar();
  if (telaId !== "revisar") atualizarContagem();
}

function irPara() {
  const id = location.hash.slice(1) || "inicio";
  telaId = TELAS[id] ? id : "inicio";
  const limite = L.somarMeses(L.mesDe(L.hojeISO()), TELAS[telaId].mesesAFrente ?? 1);
  if (TELAS[telaId].comMes && estado.mes > limite) estado.mes = limite;
  fecharFolha(true);
  window.scrollTo(0, 0);
  carregar();
}

// ---------------------------------------------------------------- entrada
function telaLogin(mensagem = "") {
  document.getElementById("toast").classList.remove("visivel");
  app.innerHTML = `
    <form class="entrada" id="login">
      <img src="${ICONE}" alt="">
      <h1>${esc(NOME_APP)}</h1>
      <p>Entre com seu e-mail e senha.</p>
      <div class="campo"><label for="l-email">E-mail</label>
        <input id="l-email" type="email" autocomplete="username" required value="${esc(lembrar("email") || "")}"></div>
      <div class="campo"><label for="l-senha">Senha</label>
        <input id="l-senha" type="password" autocomplete="current-password" required></div>
      <p class="erro" id="l-erro">${esc(mensagem)}</p>
      <button class="salvar" type="submit">Entrar</button>
    </form>`;
  document.getElementById("login").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const botao = ev.target.querySelector("button");
    const email = document.getElementById("l-email").value.trim();
    botao.disabled = true; botao.textContent = "Entrando…";
    try {
      await api.entrar(email, document.getElementById("l-senha").value);
      guardar("email", email);
      await entrar();
    } catch (e) {
      document.getElementById("l-erro").textContent = e.message;
      botao.disabled = false; botao.textContent = "Entrar";
    }
  });
}

function telaSimples(titulo, texto, comSair = false) {
  app.innerHTML = `<div class="entrada"><img src="${ICONE}" alt="">
    <h1>${esc(titulo)}</h1><p>${texto}</p>
    ${comSair ? `<button class="salvar" data-acao="sair">Sair</button>` : ""}</div>`;
}

async function entrar() {
  estado.email = (await api.sessao())?.user?.email ?? "";
  const cache = lembrar("cadastros");
  try {
    estado.nome = await api.meuNome();
    if (estado.nome) await recarregarCadastros();
  } catch (e) {
    console.error(e);
    if (!lembrar("nome") || !cache) {
      telaSimples("Sem conexão", "Não consegui falar com o banco de dados. Confira a internet e abra o app de novo.");
      return;
    }
    estado.nome = lembrar("nome");
    aplicarCadastros(cache);
  }
  if (!estado.nome) {
    telaSimples("Acesso ainda não liberado", `O e-mail <b>${esc(estado.email)}</b> entrou, mas não está na lista de
      membros do app. Inclua-o na tabela <code>membros</code> do Supabase.`, true);
    return;
  }
  guardar("nome", estado.nome);
  irPara();
  corrigirFaturas();
}

/** Pagamento da fatura anterior que entrou como receita no cartão vira transferência. */
async function corrigirFaturas() {
  try {
    const cats = await api.categorias();
    const faltam = ["Outros recebimentos", "Auxílio pesquisador"].filter((n) => !cats.some((c) => c.nome === n));
    for (const nome of faltam) await api.criarCategoria(nome);
    if (faltam.length) await recarregarCadastros();
    const n = await api.corrigirPagamentosFatura();
    const ni = await api.corrigirInvestimentos();
    if (ni) aviso(ni === 1 ? "1 aplicação foi para a categoria Investimento." : `${ni} aplicações foram para a categoria Investimento.`);
    if (!n && !ni) return;
    await recarregarCadastros();
    if (n) aviso(n === 1 ? "1 pagamento de fatura foi tirado das entradas." : `${n} pagamentos de fatura foram tirados das entradas.`);
    carregar();
  } catch (e) { console.error(e); }
}

async function sair() {
  await api.sair();
  esquecer("inicio:"); esquecer("cadastros"); esquecer("nome");
  Object.values(TELAS).forEach((t) => t.limpar?.());
  estado.nome = null;
  telaLogin();
}

// ---------------------------------------------------------------- eventos
document.addEventListener("click", async (ev) => {
  const alvo = ev.target.closest("[data-acao]");
  if (!alvo || alvo.disabled) return;
  const acao = alvo.dataset.acao;
  if (acao === "fechar-folha") { fecharFolha(); return; }
  const folha = folhaAberta();
  if (folha && folha.el.contains(alvo)) {
    try { await folha.acao(acao, alvo, folha); } catch (e) { console.error(e); aviso(`Erro: ${e.message}`); }
    return;
  }
  switch (acao) {
    case "mes-ant": ctx.trocarMes(L.somarMeses(estado.mes, -1)); return;
    case "mes-prox": ctx.trocarMes(L.somarMeses(estado.mes, 1)); return;
    case "lancar": abrirLancamento(ctx); return;
    case "mov": abrirDetalhe(ctx, Number(alvo.dataset.valor)).catch((e) => aviso(`Erro: ${e.message}`)); return;
    case "atualizar": await recarregarCadastros().catch(() => {}); aviso("Dados atualizados."); carregar(); return;
    case "sair": sair(); return;
  }
  try { await TELAS[telaId].acao?.(acao, alvo, ctx); }
  catch (e) { console.error(e); aviso(`Erro: ${e.message}`); }
});

document.addEventListener("change", (ev) => {
  const folha = folhaAberta();
  if (folha && folha.el.contains(ev.target)) return;
  TELAS[telaId].mudanca?.(ev, ctx);
});

document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") fecharFolha(); });
window.addEventListener("hashchange", () => { if (estado.nome) irPara(); });

// Ao voltar para o app depois de um tempo, atualiza os números
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !estado.nome || folhaAberta()) return;
  if (Date.now() - estado.carregadoEm > 6 * 3600_000) estado.mes = L.mesDe(L.hojeISO());
  if (Date.now() - estado.carregadoEm > 60_000) carregar();
});

// ---------------------------------------------------------------- início
async function iniciar() {
  document.title = NOME_APP;
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register(new URL("sw.js", import.meta.url)).catch(() => {});
  }
  try {
    if (new URLSearchParams(location.search).has("demo")) {
      api = criarApi((await import("./demo.js")).criarSupabaseDemo());
    } else {
      if (!SUPABASE_KEY || SUPABASE_KEY.startsWith("COLE_")) {
        telaSimples("Falta configurar", "Abra o arquivo <code>config.js</code> e cole a chave do Supabase.");
        return;
      }
      const { createClient } = await import(SUPABASE_JS);
      api = criarApi(createClient(SUPABASE_URL, SUPABASE_KEY));
    }
  } catch (e) {
    console.error(e);
    telaSimples("Sem conexão", "Não consegui abrir o app. Confira a internet e tente de novo.");
    return;
  }
  if (await api.sessao()) await entrar();
  else telaLogin();
}

iniciar();
