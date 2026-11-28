// Peças de tela compartilhadas: texto seguro, avisos, folhas que sobem de baixo, memória local.
import * as L from "./logica.js";
import { PREFIXO } from "./config.js";

export const esc = (t) => String(t ?? "").replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function guardar(chave, valor) {
  try { localStorage.setItem(PREFIXO + chave, JSON.stringify(valor)); } catch { /* sem espaço ou bloqueado */ }
}
export function lembrar(chave) {
  try { return JSON.parse(localStorage.getItem(PREFIXO + chave)); } catch { return null; }
}
export function esquecer(prefixo) {
  try { Object.keys(localStorage).filter((k) => k.startsWith(PREFIXO + prefixo)).forEach((k) => localStorage.removeItem(k)); }
  catch { /* ok */ }
}

let tempoAviso;
export function aviso(texto) {
  const t = document.getElementById("toast");
  t.textContent = texto;
  t.classList.add("visivel");
  clearTimeout(tempoAviso);
  tempoAviso = setTimeout(() => t.classList.remove("visivel"), 3200);
}

/** Ícone redondo da categoria, com a mesma cor do Streamlit. */
export function icone(nomeCategoria, { quadrado = false, positivo = false } = {}) {
  const cor = positivo ? "#2F7D5B" : L.corCategoria(nomeCategoria);
  return `<span class="ico${quadrado ? " quadrado" : ""}" style="background:${cor}22">${L.icone(nomeCategoria)}</span>`;
}

// ---------------------------------------------------------------- folha (bottom sheet)
let folhaAtual = null;

/**
 * Abre uma folha. `acao(nome, alvo, folha)` recebe os cliques em [data-acao] dentro dela.
 * Devolve { el, fechar, redesenhar(html) }.
 */
export function abrirFolha({ titulo, html, acao = () => {}, aoAbrir = () => {} }) {
  fecharFolha(true);
  const camada = document.createElement("div");
  camada.className = "camada";
  camada.innerHTML = `
    <div class="veu" data-acao="fechar-folha"></div>
    <div class="folha" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
      <div class="puxador"></div>
      <div class="folha-topo"><h2>${esc(titulo)}</h2>
        <button class="fechar" data-acao="fechar-folha" aria-label="Fechar">✕</button></div>
      <div class="folha-corpo">${html}</div>
    </div>`;
  document.body.appendChild(camada);
  document.body.classList.add("travado");
  const folha = {
    el: camada,
    corpo: camada.querySelector(".folha-corpo"),
    fechar: () => fecharFolha(),
    redesenhar(novo) { this.corpo.innerHTML = novo; rolarSelecionados(this.corpo); },
    acao,
  };
  folhaAtual = folha;
  requestAnimationFrame(() => { camada.classList.add("aberta"); rolarSelecionados(camada); });
  aoAbrir(folha);
  return folha;
}

export function fecharFolha(imediato = false) {
  const f = folhaAtual;
  if (!f) return;
  folhaAtual = null;
  document.body.classList.remove("travado");
  f.el.classList.remove("aberta");
  if (imediato) f.el.remove(); else setTimeout(() => f.el.remove(), 260);
}

export const folhaAberta = () => folhaAtual;

/** Pergunta de confirmação dentro de uma folha (no lugar do confirm do navegador). */
export function confirmar({ titulo, texto, botao = "Confirmar", perigo = false }) {
  return new Promise((resolver) => {
    let respondeu = false;
    abrirFolha({
      titulo,
      html: `<p class="texto-folha">${texto}</p>
        <button class="salvar${perigo ? " perigo" : ""}" data-acao="sim">${esc(botao)}</button>
        <button class="secundario" data-acao="nao">Voltar</button>`,
      acao: (a) => {
        if (a === "sim" || a === "nao") { respondeu = true; fecharFolha(); resolver(a === "sim"); }
      },
    });
    const observar = setInterval(() => {
      if (!folhaAtual && !respondeu) { clearInterval(observar); resolver(false); }
      if (respondeu) clearInterval(observar);
    }, 200);
  });
}

/** Lista de categorias em chips. `selecionada` = id ou "nova". */
export function chipsCategorias(categorias, selecionada, { comNova = true, acao = "cat" } = {}) {
  const lista = [...categorias.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return lista.map((c) => `<button class="chip" data-acao="${acao}" data-valor="${c.id}"
      aria-pressed="${c.id === selecionada}">${L.icone(c.nome)} ${esc(c.nome)}</button>`).join("")
    + (comNova ? `<button class="chip novo" data-acao="${acao}-nova" aria-pressed="${selecionada === "nova"}">+ Nova</button>` : "");
}

export function linhaMovimento(l, { categorias, contas, extra = "" }) {
  const nomeCat = categorias.get(l.categoria_id)?.nome ?? "Sem categoria";
  const meta = [esc(nomeCat), esc(contas.get(l.conta_id)?.nome ?? "")];
  if (l.total_parcelas) meta.push(`parcela ${l.parcela}/${l.total_parcelas}`);
  if (l.status === "pendente") meta.push(`<span class="selo">a confirmar</span>`);
  return `<div class="mov">
    ${icone(nomeCat, { quadrado: true, positivo: l.valor_centavos > 0 })}
    <div class="mov-txt"><div class="mov-desc">${esc(l.descricao || nomeCat)}</div>
      <div class="mov-meta">${meta.map((m) => `<span>${m}</span>`).join("")}</div></div>
    <span class="mov-val ${l.valor_centavos > 0 ? "pos" : ""}">${L.brl(l.valor_centavos, { sinal: true })}</span>
    ${extra}
  </div>`;
}

export function listaPorDia(lancamentos, opcoes) {
  return L.agruparPorDia(lancamentos).map((g) => `
    <div class="dia">${esc(L.rotuloDia(g.data))}</div>
    ${g.itens.map((l) => `<button class="linha-toque" data-acao="mov" data-valor="${l.id}">${linhaMovimento(l, opcoes)}</button>`).join("")}`).join("");
}

/** Deixa à vista o item escolhido em listas que rolam (chips de conta, categoria e período). */
export function rolarSelecionados(raiz = document) {
  for (const lista of raiz.querySelectorAll(".chips, .segmentos.rolavel")) {
    const el = lista.querySelector('[aria-pressed="true"]');
    if (!el) continue;
    const a = lista.getBoundingClientRect(), b = el.getBoundingClientRect();
    if (lista.scrollWidth > lista.clientWidth && (b.left < a.left || b.right > a.right)) {
      lista.scrollLeft += b.left - a.left - 16;
    }
    if (lista.scrollHeight > lista.clientHeight && (b.top < a.top || b.bottom > a.bottom)) {
      lista.scrollTop += b.top - a.top - 6;
    }
  }
}
