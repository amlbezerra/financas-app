// Importar extrato: OFX ou CSV do banco, conciliação com o que foi lançado e conferência do saldo.
import * as L from "./logica.js";
import * as Lt from "./leitura.js";
import { aviso, confirmar, esc } from "./ui.js";

const s = { contaId: null, fatura: null, arquivo: null, csv: null, inverter: false, resultado: null, importando: false };
let importacoes = null;

export default {
  id: "importar",
  titulo: "Importar extrato",
  voltar: "mais",

  async carregar(ctx) {
    if (s.contaId == null || !ctx.estado.contasMap.has(s.contaId)) s.contaId = ctx.estado.contas[0]?.id ?? null;
    importacoes = await ctx.api.importacoes();
  },

  desenhar(ctx) {
    const contas = ctx.estado.contas;
    if (!contas.length) return `<p class="vazio">Cadastre uma conta em <b>Configurações</b> antes de importar.</p>`;
    if (!ctx.estado.contasMap.has(s.contaId)) s.contaId = contas[0].id;
    const conta = ctx.estado.contasMap.get(s.contaId);
    const mesHoje = L.mesDe(L.hojeISO());
    if (conta.tipo === "cartao" && !s.fatura) s.fatura = mesHoje;
    let html = `
      <div class="campo"><span class="rotulo">Conta ou cartão</span>
        <div class="chips uma-linha">${contas.map((c) => `<button class="chip" data-acao="conta" data-valor="${c.id}"
          aria-pressed="${c.id === s.contaId}">${c.tipo === "cartao" ? "💳" : "🏦"} ${esc(c.nome)}</button>`).join("")}</div></div>
      ${conta.tipo === "cartao" ? `<div class="campo"><span class="rotulo">Fatura que fecha em</span>
        <div class="chips uma-linha">${[-3, -2, -1, 0, 1, 2].map((i) => L.somarMeses(mesHoje, i)).map((m) =>
          `<button class="chip" data-acao="fatura" data-valor="${m}" aria-pressed="${m === s.fatura}">${esc(L.nomeMes(m, true))}</button>`).join("")}
        </div></div>` : ""}
      <label class="arquivo">
        <input type="file" id="i-arquivo" accept=".ofx,.csv,.txt,text/csv,application/x-ofx">
        <span class="arquivo-ico" aria-hidden="true">📄</span>
        <span><b>${s.arquivo ? esc(s.arquivo.nome) : "Escolher arquivo do banco"}</b>
          <small>${s.arquivo ? "Toque para trocar" : "OFX ou CSV, baixado do app ou site do banco"}</small></span>
      </label>`;
    if (s.arquivo) html += s.arquivo.tipo === "csv" ? opcoesCSV() : "";
    if (s.arquivo) {
      html += `<label class="alternar"><input type="checkbox" id="i-inverter" ${s.inverter ? "checked" : ""}>
          <span><b>Inverter sinal</b><small>Marque se as compras vêm positivas no arquivo (comum em fatura de cartão)</small></span></label>
        <p class="erro" id="i-erro"></p>
        <button class="salvar" data-acao="importar" ${s.importando ? "disabled" : ""}>${s.importando ? "Importando…" : "Importar e conferir"}</button>`;
    }
    if (s.resultado) html += `<div class="resultado">${s.resultado.map(([tipo, t]) => `<p class="r-${tipo}">${t}</p>`).join("")}</div>`;
    if (importacoes?.length) {
      html += `<section class="espaco-topo"><h2>Importações anteriores</h2>${importacoes.map((i) => `
        <div class="cartao linha"><div class="mov-txt">
          <div class="mov-desc"><b>${esc(ctx.estado.contasMap.get(i.conta_id)?.nome ?? "Conta")}</b></div>
          <div class="mov-meta"><span>${esc((i.quando ?? "").slice(8, 10))}/${esc((i.quando ?? "").slice(5, 7))} ${esc((i.quando ?? "").slice(11, 16))}</span>
            <span>${i.linhas} movimentos</span><span>+${L.brl(i.entradas)}</span><span>−${L.brl(i.saidas)}</span></div></div>
          <button class="chip" data-acao="desfazer" data-valor="${esc(i.lote)}">Desfazer</button></div>`).join("")}</section>`;
    }
    return html;
  },

  async mudanca(ev, ctx) {
    const id = ev.target.id;
    if (id === "i-arquivo" && ev.target.files[0]) await lerArquivo(ev.target.files[0], ctx);
    if (id === "i-inverter") s.inverter = ev.target.checked;
    if (id?.startsWith("c-")) {
      const o = s.csv.o, campo = id.slice(2), v = ev.target.value;
      if (campo === "sep" || campo === "pular") {
        s.csv[campo] = campo === "pular" ? Math.max(0, Number(v) || 0) : v;
        montarTabela();
        ctx.redesenhar();
      } else if (campo === "ignorar") o.ignorar = v.split(",");
      else o[campo] = v === "" ? null : v;
    }
  },

  async acao(a, alvo, ctx) {
    const v = alvo.dataset.valor;
    if (a === "conta") {
      s.contaId = Number(v); s.fatura = null;
      s.inverter = s.arquivo?.tipo === "csv" && ctx.estado.contasMap.get(s.contaId).tipo === "cartao";
      ctx.redesenhar();
    }
    if (a === "fatura") { s.fatura = v; ctx.redesenhar(); }
    if (a === "importar") await importar(ctx);
    if (a === "desfazer") {
      if (await confirmar({ titulo: "Desfazer importação", texto: "Os lançamentos criados por ela saem, e os que ela tinha confirmado voltam a ficar a confirmar. Depois dá para importar o arquivo de novo.",
                            botao: "Desfazer", perigo: true })) {
        const n = await ctx.api.desfazerImportacao(v);
        aviso(`Importação desfeita (${n} movimentos).`);
        s.resultado = null;
        await ctx.recarregarCadastros();
        ctx.recarregar();
      }
    }
  },
  limpar() { Object.assign(s, { arquivo: null, csv: null, resultado: null }); importacoes = null; },
};

async function lerArquivo(file, ctx) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { texto, codificacao } = Lt.decodificar(bytes);
  const ofx = /\.ofx$/i.test(file.name) || /<OFX>/i.test(texto.slice(0, 4000));
  s.arquivo = { nome: file.name, texto, tipo: ofx ? "ofx" : "csv", codificacao };
  s.resultado = null;
  s.inverter = !ofx && ctx.estado.contasMap.get(s.contaId)?.tipo === "cartao";
  if (!ofx) {
    s.csv = { sep: Lt.detectarSeparador(texto), pular: 0, o: null };
    montarTabela();
  }
  ctx.redesenhar();
}

function montarTabela() {
  const c = s.csv;
  try {
    c.tabela = Lt.tabelaCSV(s.arquivo.texto, { sep: c.sep, pular: c.pular });
    c.erro = c.tabela.colunas.length < 2 ? "Não encontrei colunas. Ajuste o separador ou as linhas a pular." : null;
  } catch (e) { c.tabela = { colunas: [], registros: [] }; c.erro = e.message; }
  const sug = Lt.sugerirColunas(c.tabela.colunas);
  c.o = { ...sug, formato_data: c.o?.formato_data ?? "%d/%m/%Y", ignorar: c.o?.ignorar ?? ["saldo", "s a l d o"] };
}

function opcoesCSV() {
  const c = s.csv, cols = c.tabela.colunas;
  const sel = (id, rotulo, valor, opcoes, vazio) => `<div class="campo"><label for="c-${id}">${rotulo}</label>
    <select id="c-${id}">${vazio ? `<option value="">—</option>` : ""}${opcoes.map(([v, t]) =>
      `<option value="${esc(v)}" ${v === valor ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
  const col = cols.map((x) => [x, x]);
  const previa = c.tabela.registros.slice(0, 5);
  return `
    ${c.erro ? `<p class="erro">${esc(c.erro)}</p>` : `<div class="previa"><table><thead><tr>${cols.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead>
      <tbody>${previa.map((r) => `<tr>${cols.map((x) => `<td>${esc(r[x] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`}
    <div class="grade2">
      ${sel("col_data", "Data", c.o.col_data, col)}
      ${sel("col_valor", "Valor", c.o.col_valor, col)}
      ${sel("col_descricao", "Descrição", c.o.col_descricao, col)}
      ${sel("col_extra", "Complemento", c.o.col_extra ?? "", col, true)}
    </div>
    <details class="ajustes"><summary>Ajustes de leitura</summary>
      <div class="grade2">
        ${sel("sep", "Separador", c.sep, [[";", ";"], [",", ","], ["\t", "Tab"]])}
        <div class="campo"><label for="c-pular">Linhas a pular no topo</label>
          <input id="c-pular" type="text" inputmode="numeric" value="${c.pular}"></div>
        ${sel("formato_data", "Formato da data", c.o.formato_data, [["%d/%m/%Y", "31/12/2026"], ["%Y-%m-%d", "2026-12-31"], ["%d/%m/%y", "31/12/26"]])}
        <div class="campo"><label for="c-ignorar">Ignorar linhas com</label>
          <input id="c-ignorar" type="text" value="${esc(c.o.ignorar.join(", "))}"></div>
      </div>
      <small class="ajuda">Arquivo em ${esc(s.arquivo.codificacao)}.</small>
    </details>`;
}

async function importar(ctx) {
  const erro = (t) => { document.getElementById("i-erro").textContent = t; };
  const conta = ctx.estado.contasMap.get(s.contaId);
  let movs, saldos;
  try {
    if (s.arquivo.tipo === "ofx") {
      movs = Lt.movimentosOFX(s.arquivo.texto, s.inverter);
      saldos = Lt.saldosOFX(s.arquivo.texto);
    } else {
      if (s.csv.erro) return erro(s.csv.erro);
      const o = { ...s.csv.o, inverter: s.inverter };
      movs = await Lt.movimentosCSV(s.csv.tabela, o);
      saldos = Lt.saldosCSV(s.csv.tabela, o);
    }
  } catch (e) { return erro(`Não consegui ler o arquivo: ${e.message}`); }
  if (!movs.length) return erro("Não encontrei movimentos no arquivo. Confira as colunas e os ajustes.");

  s.importando = true; ctx.redesenhar();
  const r = [];
  try {
    const novas = await ctx.api.registrarLinhas(conta.id, movs, conta.tipo === "cartao" ? s.fatura : null);
    const c = await ctx.api.conciliar();
    r.push(["ok", `${novas} movimentos novos de ${movs.length} no arquivo. ${c.conciliadas} bateram com lançamentos de vocês e ${c.novas} entraram como novos.`]);
    if (c.revisao) r.push(["info", `${c.revisao} precisam de uma olhada em <b>Revisar</b>.`]);
    if (conta.tipo === "corrente") {
      if (saldos.anterior && await ctx.api.definirSaldoInicial(conta.id, saldos.anterior.data, saldos.anterior.centavos, true)) {
        r.push(["info", `Saldo de ${L.brl(saldos.anterior.centavos)} em ${dmA(saldos.anterior.data)} registrado como ponto de partida.`]);
      }
      if (saldos.final) {
        const calc = (await ctx.api.saldos(saldos.final.data)).find((x) => x.conta_id === conta.id);
        if (calc) {
          const dif = Number(calc.saldo_centavos) - saldos.final.centavos;
          r.push(dif === 0 ? ["ok", `Saldo confere com o banco: ${L.brl(saldos.final.centavos)} em ${dmA(saldos.final.data)}.`]
            : ["alerta", `O banco mostra ${L.brl(saldos.final.centavos)} em ${dmA(saldos.final.data)} e o app calcula ${L.brl(Number(calc.saldo_centavos))} (diferença de ${L.brl(dif)}). Confira o sinal, movimentos faltando ou itens em revisão.`]);
        }
      }
    }
    s.arquivo = null; s.csv = null;
  } catch (e) { r.push(["alerta", `A importação falhou: ${esc(e.message)}`]); }
  s.resultado = r; s.importando = false;
  await ctx.recarregarCadastros();
  ctx.recarregar();
}
const dmA = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
