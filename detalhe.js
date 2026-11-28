// Detalhe de um lançamento: ver, corrigir e excluir.
import * as L from "./logica.js";
import { abrirFolha, aviso, chipsCategorias, confirmar, esc, fecharFolha } from "./ui.js";

const dma = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const paraCampo = (c) => (Math.abs(c) / 100).toFixed(2).replace(".", ",");

export async function abrirDetalhe(ctx, id) {
  const l = await ctx.api.lancamento(id);
  if (!l) { aviso("Esse lançamento não existe mais."); ctx.recarregar(); return; }
  const conta = ctx.estado.contasMap.get(l.conta_id);
  // Só o que foi lançado à mão e ainda não bateu com o extrato pode mudar valor, data ou ser excluído
  const livre = l.origem === "manual" && l.status === "pendente";
  const parcelado = Boolean(l.total_parcelas);
  let cat = l.categoria_id;

  const html = () => `
    <div class="det-valor ${l.valor_centavos > 0 ? "pos" : ""}">${L.brl(l.valor_centavos, { sinal: true })}</div>
    <div class="det-info">
      <span>${esc(conta?.nome ?? "")}</span><span>${dma(l.data)}</span>
      ${parcelado ? `<span>parcela ${l.parcela}/${l.total_parcelas}</span>` : ""}
      ${l.fatura ? `<span>fatura ${esc(L.nomeMes(l.fatura, true))}</span>` : ""}
      <span class="${l.status === "pendente" ? "selo" : ""}">${l.status === "pendente" ? "a confirmar" : "confirmado pelo extrato"}</span>
      ${l.autor ? `<span>lançado por ${esc(l.autor)}</span>` : l.origem === "importado" ? "<span>veio do extrato</span>" : ""}
    </div>
    ${livre && !parcelado ? `<div class="linha2">
        <div class="campo"><label for="d-valor">Valor (R$)</label>
          <input id="d-valor" type="text" inputmode="decimal" value="${paraCampo(l.valor_centavos)}"></div>
        <div class="campo"><label for="d-data">Data</label><input id="d-data" type="date" value="${l.data}"></div>
      </div>` : ""}
    <div class="campo"><label for="d-desc">Descrição</label>
      <input id="d-desc" type="text" value="${esc(l.descricao ?? "")}" placeholder="Sem descrição"></div>
    <div class="campo"><span class="rotulo">Categoria</span>
      <div class="chips">${chipsCategorias(ctx.estado.categorias, cat)}</div>
      <input id="d-nova" type="text" placeholder="Nome da nova categoria" ${cat === "nova" ? "" : "hidden"} class="espaco"
             aria-label="Nova categoria"></div>
    <p class="erro" id="d-erro"></p>
    <button class="salvar" data-acao="salvar">Salvar alterações</button>
    ${livre ? `<button class="secundario perigo-txt" data-acao="excluir">Excluir lançamento</button>`
      : `<p class="nota">Este lançamento já bateu com o extrato do banco, então valor e data vêm de lá.
         Para tirá-lo, desfaça a importação em Mais › Importar extrato.</p>`}`;

  abrirFolha({
    titulo: l.descricao || ctx.estado.categorias.get(l.categoria_id)?.nome || "Lançamento",
    html: html(),
    acao: async (a, alvo, folha) => {
      const campos = () => ({
        valor: document.getElementById("d-valor")?.value, data: document.getElementById("d-data")?.value,
        desc: document.getElementById("d-desc").value, nova: document.getElementById("d-nova").value,
      });
      if (a === "cat" || a === "cat-nova") {
        const c = campos();
        cat = a === "cat-nova" ? (cat === "nova" ? null : "nova") : (cat === Number(alvo.dataset.valor) ? null : Number(alvo.dataset.valor));
        folha.redesenhar(html());
        if (c.valor != null) { document.getElementById("d-valor").value = c.valor; document.getElementById("d-data").value = c.data; }
        document.getElementById("d-desc").value = c.desc;
        document.getElementById("d-nova").value = c.nova;
        if (cat === "nova") document.getElementById("d-nova").focus();
      }
      if (a === "salvar") {
        const c = campos();
        const erro = (t) => { document.getElementById("d-erro").textContent = t; };
        const mudancas = { descricao: c.desc.trim() || null };
        if (c.valor != null) {
          const v = L.centavosDeTexto(c.valor);
          if (!(v > 0)) return erro("Informe o valor, por exemplo 85,90.");
          if (!c.data) return erro("Informe a data.");
          mudancas.valor_centavos = l.valor_centavos < 0 ? -v : v;
          mudancas.data = c.data;
          if (conta?.tipo === "cartao") mudancas.fatura = L.faturaDaCompra(c.data, conta.dia_fechamento);
        }
        alvo.disabled = true;
        try {
          let catId = cat;
          if (cat === "nova") { catId = (await ctx.api.criarCategoria(c.nova)).id; await ctx.recarregarCadastros(); }
          mudancas.categoria_id = catId;
          await ctx.api.atualizarLancamento(l.id, mudancas);
          fecharFolha();
          aviso("Lançamento atualizado.");
          if (catId != null && catId !== l.categoria_id) await verificarDuplicata(ctx, l);
          ctx.recarregar();
        } catch (e) { erro(e.message); alvo.disabled = false; }
      }
      if (a === "excluir") {
        let ids = [l.id];
        if (parcelado) {
          const pend = await ctx.api.parcelasPendentes(l.compra_id);
          if (pend.length > 1) {
            const todas = await confirmar({ titulo: "Compra parcelada",
              texto: `Esta é a parcela ${l.parcela} de ${l.total_parcelas}. Excluir as ${pend.length} parcelas que ainda estão a confirmar? Para tirar só esta, toque em Voltar e depois em "Só esta parcela".`,
              botao: `Excluir ${pend.length} parcelas`, perigo: true });
            if (todas) ids = pend.map((p) => p.id);
            else {
              if (!await confirmar({ titulo: "Só esta parcela", texto: `Excluir apenas a parcela ${l.parcela}?`,
                                     botao: "Excluir esta parcela", perigo: true })) return;
            }
            await ctx.api.excluirLancamentos(ids);
            aviso(ids.length > 1 ? `${ids.length} parcelas excluídas.` : "Parcela excluída.");
            ctx.recarregar();
            return;
          }
        }
        if (await confirmar({ titulo: "Excluir lançamento",
            texto: `<b>${esc(l.descricao || "Sem descrição")}</b>, ${L.brl(l.valor_centavos)} em ${dma(l.data)}, será apagado.`,
            botao: "Excluir", perigo: true })) {
          await ctx.api.excluirLancamentos(ids);
          aviso("Lançamento excluído.");
          ctx.recarregar();
        }
      }
    },
  });
}

/** Depois de categorizar um lançamento confirmado, oferece apagar o lançado à mão que é o mesmo pagamento. */
export async function verificarDuplicata(ctx, l) {
  if (l.status !== "confirmado") return false;
  const iguais = await ctx.api.pendentesIguais(l);
  if (!iguais.length) return false;
  const p = iguais[0];
  const sim = await confirmar({
    titulo: "Parece o mesmo pagamento",
    texto: `Também existe <b>${esc(p.descricao || "um lançamento")}</b> de ${L.brl(p.valor_centavos)} em ${dma(p.data)}, lançado à mão e ainda a confirmar, na mesma conta. Se for o mesmo pagamento, ele sai e fica só o do extrato.`,
    botao: "Apagar o repetido",
  });
  if (sim) { await ctx.api.excluirLancamentos(p.id); aviso("Repetido apagado. Ficou só o do extrato."); }
  return sim;
}
