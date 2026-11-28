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
export function resumoMes(lancamentos, categorias) {
  let receitas = 0, despesas = 0, pendentes = 0;
  const porCat = new Map();
  for (const l of lancamentos) {
    if (l.status === "pendente") pendentes++;
    const cat = categorias.get(l.categoria_id);
    if (cat?.transferencia) continue;
    if (l.valor_centavos > 0) receitas += l.valor_centavos;
    else {
      despesas -= l.valor_centavos;
      const nome = cat?.nome ?? "Sem categoria";
      const atual = porCat.get(nome) ?? { nome, valor: 0, qtd: 0 };
      atual.valor -= l.valor_centavos; atual.qtd++;
      porCat.set(nome, atual);
    }
  }
  const porCategoria = [...porCat.values()].sort((a, b) => b.valor - a.valor);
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
  ["sem categoria", "❔"]];

export function icone(nome) {
  const n = (nome ?? "").toLowerCase();
  return ICONES.find(([chave]) => n.includes(chave))?.[1] ?? "🏷️";
}
