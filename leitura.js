// Leitura de extratos (OFX e CSV), com as mesmas regras do importacao.py.
// O identificador de cada linha de CSV é igual ao do Streamlit, então importar o mesmo
// arquivo pelos dois não duplica nada.
import { somarDias } from "./logica.js";

// ---------- texto do arquivo ----------
export function decodificar(bytes) {
  try {
    return { texto: new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, ""),
             codificacao: "utf-8" };
  } catch {
    return { texto: new TextDecoder("windows-1252").decode(bytes), codificacao: "latin-1" };
  }
}

export function detectarSeparador(texto) {
  const amostra = texto.slice(0, 3000);
  return [";", ",", "\t"].map((s) => [s, amostra.split(s).length - 1])
    .sort((a, b) => b[1] - a[1])[0][0];
}

/** CSV com aspas, como o módulo csv do Python. */
export function lerCSV(texto, sep) {
  const linhas = [];
  let campo = "", linha = [], aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = "";
    } else campo += c;
  }
  if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}

/** Tabela com cabeçalho, pulando linhas de topo (como o DictReader depois de next(f)). */
export function tabelaCSV(texto, { sep, pular = 0 }) {
  const corpo = texto.split(/\r\n|\n|\r/).slice(pular).join("\n");
  const [cab = [], ...resto] = lerCSV(corpo, sep);
  const colunas = cab;
  const registros = resto.filter((l) => !(l.length === 1 && l[0] === "")).map((l) =>
    Object.fromEntries(colunas.map((c, i) => [c, l[i] ?? null])));
  return { colunas, registros };
}

export function sugerirColunas(colunas) {
  const achar = (nomes, padrao) => {
    const i = colunas.findIndex((c) => nomes.some((n) => c.toLowerCase().includes(n)));
    return colunas[i >= 0 ? i : Math.min(padrao, colunas.length - 1)];
  };
  return {
    col_data: achar(["data"], 0),
    col_valor: achar(["valor"], 1),
    col_descricao: achar(["lança", "lanca", "hist", "descri"], 2),
    col_extra: colunas.find((c) => c.toLowerCase().includes("detalhe")) ?? null,
  };
}

// ---------- valores e datas ----------
/** Mesmo texto que o Decimal do Python produziria (base do identificador da linha). */
function numeroTexto(bruto) {
  let t = bruto.trim().replaceAll("R$", "").replace(/ /g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replaceAll(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) throw new Error(`valor inválido: "${bruto}"`);
  if (t.startsWith("+")) t = t.slice(1);
  return t;
}
const inverterTexto = (t) => (t.startsWith("-") ? t.slice(1) : "-" + t);
const centavos = (t) => Math.round(Number(t) * 100);

export const FORMATOS_DATA = ["%d/%m/%Y", "%Y-%m-%d", "%d/%m/%y"];

export function lerData(texto, formato) {
  const t = texto.trim();
  let m, a, mes, d;
  if (formato === "%d/%m/%Y" && (m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [, d, mes, a] = m;
  else if (formato === "%Y-%m-%d" && (m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, a, mes, d] = m;
  else if (formato === "%d/%m/%y" && (m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/))) {
    [, d, mes, a] = m;
    a = Number(a) < 69 ? 2000 + Number(a) : 1900 + Number(a);
  } else throw new Error(`data "${texto}" não está no formato escolhido`);
  return `${a}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

async function sha1(texto) {
  const b = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(texto));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// ---------- CSV ----------
/**
 * Movimentos de um CSV. Opções: col_data, col_valor, col_descricao, col_extra,
 * formato_data, inverter, ignorar (lista de textos).
 */
export async function movimentosCSV(tabela, o) {
  const ignorar = (o.ignorar ?? []).map((i) => i.trim().toLowerCase()).filter(Boolean);
  const vistos = new Map();
  const saida = [];
  for (const r of tabela.registros) {
    if (!(r[o.col_data] ?? "").trim()) continue;
    let desc = (r[o.col_descricao] ?? "").trim();
    if (o.col_extra) desc = `${desc} ${(r[o.col_extra] ?? "").trim()}`.trim();
    if (ignorar.some((i) => desc.toLowerCase().includes(i))) continue;
    const bruto = (r[o.col_valor] ?? "").trim();
    if (!bruto) continue;
    let valor = numeroTexto(bruto);
    if (o.inverter) valor = inverterTexto(valor);
    const data = lerData(r[o.col_data], o.formato_data);
    const chave = `${data}|${valor}|${desc}`;
    vistos.set(chave, (vistos.get(chave) ?? 0) + 1);
    saida.push({ id_externo: await sha1(`${chave}|${vistos.get(chave)}`), data,
                 valor_centavos: centavos(valor), descricao: desc });
  }
  return saida;
}

/** Linhas de saldo do extrato do BB: "Saldo Anterior" (abertura) e "S A L D O" (final). */
export function saldosCSV(tabela, o) {
  const saldos = { anterior: null, final: null };
  for (const r of tabela.registros) {
    const desc = (r[o.col_descricao] ?? "").trim().toLowerCase();
    const bruto = (r[o.col_valor] ?? "").trim(), dt = (r[o.col_data] ?? "").trim();
    if (!bruto || !dt) continue;
    let item;
    try { item = { data: lerData(dt, o.formato_data), centavos: centavos(numeroTexto(bruto)) }; }
    catch { continue; }
    if (desc.includes("saldo anterior")) saldos.anterior = item;
    else if (desc.replace(/ /g, "") === "saldo") saldos.final = item;
  }
  return saldos;
}

// ---------- OFX ----------
const tag = (bloco, nome) => {
  const m = bloco.match(new RegExp(`<${nome}>([^<\\r\\n]*)`, "i"));
  return m ? m[1].trim() : null;
};
const dataOFX = (t) => `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
const valorOFX = (t) => centavos(t.replace(",", "."));

export function movimentosOFX(texto, inverter = false) {
  const blocos = texto.split(/<STMTTRN>/i).slice(1).map((b) => b.split(/<\/STMTTRN>/i)[0]);
  if (!blocos.length && !/<OFX>/i.test(texto)) throw new Error("o arquivo não parece um OFX.");
  return blocos.map((b) => ({
    id_externo: tag(b, "FITID"),
    data: dataOFX(tag(b, "DTPOSTED")),
    valor_centavos: valorOFX(tag(b, "TRNAMT")) * (inverter ? -1 : 1),
    descricao: tag(b, "MEMO") || tag(b, "NAME") || "",
  }));
}

/** No OFX vem o saldo final; o anterior é ele menos os movimentos do arquivo. */
export function saldosOFX(texto) {
  const bal = texto.split(/<LEDGERBAL>/i)[1];
  const valor = bal && tag(bal, "BALAMT");
  if (!valor) return { anterior: null, final: null };
  const final = valorOFX(valor);
  const movs = movimentosOFX(texto);
  const dtBal = tag(bal, "DTASOF");
  const dataFinal = dtBal ? dataOFX(dtBal) : (movs.length ? movs.map((m) => m.data).sort().at(-1) : null);
  if (!movs.length) return { anterior: { data: dataFinal, centavos: final }, final: { data: dataFinal, centavos: final } };
  const anterior = final - movs.reduce((s, m) => s + m.valor_centavos, 0);
  return { anterior: { data: somarDias(movs.map((m) => m.data).sort()[0], -1), centavos: anterior },
           final: { data: dataFinal, centavos: final } };
}

// ---------------------------------------------------------------- relatório de investimentos (PDF do BB)
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4/legacy/build/pdf.min.mjs";

/** Linhas de texto de um PDF (usa o pdf.js, baixado só quando precisa). */
export async function linhasDoPDF(bytes, pdfjs = null) {
  if (!pdfjs) {
    pdfjs = await import(PDFJS);
    pdfjs.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/legacy/build/pdf.worker.min.mjs`;
  }
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  let texto = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    texto += c.items.map((it) => it.str + (it.hasEOL ? "\n" : " ")).join("") + "\n";
  }
  return texto.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
}

const VALOR = "R\\$ ?(-?[\\d.]+,\\d{2})";
const dataISO = (dma) => `${dma.slice(6, 10)}-${dma.slice(3, 5)}-${dma.slice(0, 2)}`;
const cent = (v) => Math.round(Number(v.replace(/\./g, "").replace(",", ".")) * 100);

/**
 * Lê o "Relatório Portfólio de Investimentos" do BB: período e, para cada ativo, saldo bruto no
 * início, entradas, saídas, saldo bruto no fim, provisão de IR/IOF e saldo líquido.
 */
export function lerRelatorioBB(linhas) {
  const tudo = linhas.join("\n");
  const per = tudo.match(/Per[ií]odo:?\s+(\d{2}\/\d{2}\/\d{4}) at[ée] (\d{2}\/\d{2}\/\d{4})/);
  if (!per) throw new Error("Não achei o período no arquivo. É o relatório de investimentos do BB?");
  const linhaAtivo = new RegExp(`^(.+?) ${VALOR} ${VALOR} ${VALOR} ${VALOR} ${VALOR} ${VALOR} [\\d.,]+%$`);
  const ler = (ini, fim) => {
    const r = [];
    for (let i = Math.max(ini, 0); i < (fim < 0 ? linhas.length : fim); i++) {
      const m = linhas[i].match(linhaAtivo);
      if (!m || /^(TOTAL|CARTEIRA)$/i.test(m[1].trim())) continue;
      r.push({ ativo: m[1].trim(), bruto_inicio_centavos: cent(m[2]), entradas_centavos: cent(m[3]),
        saidas_centavos: cent(m[4]), bruto_centavos: cent(m[5]), ir_centavos: cent(m[6]), liquido_centavos: cent(m[7]) });
    }
    return r;
  };
  // Ativo por ativo fica em "Distribuição da carteira"; se não achar, usa as classes do resumo
  const ini = linhas.findIndex((l) => /^DISTRIBUI[CÇ][AÃ]O DA CARTEIRA/i.test(l));
  const fim = linhas.findIndex((l, i) => i > ini && /^Liquidez da carteira/i.test(l));
  let ativos = ini >= 0 ? ler(ini, fim) : [];
  if (!ativos.length) ativos = ler(0, -1);
  if (!ativos.length) throw new Error("Não achei os saldos dos investimentos no arquivo.");
  // nomes repetidos (o mesmo título em datas diferentes) ficam somados
  const porNome = new Map();
  for (const a of ativos) {
    const x = porNome.get(a.ativo);
    if (!x) { porNome.set(a.ativo, { ...a }); continue; }
    for (const k of Object.keys(a)) if (k !== "ativo") x[k] += a[k];
  }
  return { inicio: dataISO(per[1]), data: dataISO(per[2]), ativos: [...porNome.values()] };
}
