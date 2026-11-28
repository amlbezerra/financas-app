// Folha de lançamento rápido (botão "Lançar" e "Pagar" do orçamento).
import * as L from "./logica.js";
import { abrirFolha, aviso, chipsCategorias, esc, fecharFolha, guardar, lembrar, rolarSelecionados } from "./ui.js";

export function abrirLancamento(ctx, preset = {}) {
  const contas = preset.soCorrente ? ctx.estado.contas.filter((c) => c.tipo === "corrente") : ctx.estado.contas;
  if (!contas.length) { aviso("Cadastre uma conta em Mais › Configurações antes de lançar."); return; }
  const ultima = lembrar("ultima-conta");
  const f = {
    tipo: preset.tipo ?? "despesa",
    contaId: preset.contaId ?? (contas.some((c) => c.id === ultima) ? ultima
      : (contas.find((c) => c.tipo === "corrente") ?? contas[0]).id),
    categoriaId: preset.categoriaId ?? null,
    parcelas: 1,
  };
  const valorInicial = preset.valor ? (preset.valor / 100).toFixed(2).replace(".", ",") : "";

  const escolhas = () => {
    const conta = ctx.estado.contasMap.get(f.contaId);
    const parcelavel = conta?.tipo === "cartao" && f.tipo === "despesa";
    return `
      <div class="campo"><span class="rotulo">Conta ou cartão</span>
        <div class="chips uma-linha">${contas.map((c) => `<button class="chip" data-acao="conta" data-valor="${c.id}"
          aria-pressed="${c.id === f.contaId}">${c.tipo === "cartao" ? "💳" : "🏦"} ${esc(c.nome)}</button>`).join("")}</div></div>
      <div class="campo"><span class="rotulo">Categoria</span>
        <div class="chips">${chipsCategorias(ctx.estado.categorias, f.categoriaId)}</div>
        <input id="f-nova" type="text" placeholder="Nome da nova categoria" ${f.categoriaId === "nova" ? "" : "hidden"}
               class="espaco" aria-label="Nova categoria"></div>
      ${parcelavel ? `<div class="campo"><span class="rotulo">Parcelas</span>
        <div class="passo"><button data-acao="parc" data-valor="-1" aria-label="Menos parcelas">−</button>
          <output>${f.parcelas}x</output><button data-acao="parc" data-valor="1" aria-label="Mais parcelas">+</button></div></div>` : ""}`;
  };

  const folha = abrirFolha({
    titulo: preset.titulo ?? "Novo lançamento",
    html: `
      <div class="tipo" role="group" aria-label="Tipo">
        <button data-acao="tipo" data-valor="despesa" aria-pressed="${f.tipo === "despesa"}">Despesa</button>
        <button data-acao="tipo" data-valor="receita" aria-pressed="${f.tipo === "receita"}">Receita</button>
      </div>
      <label class="valor"><span>R$</span>
        <input id="f-valor" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Valor" value="${valorInicial}"></label>
      <div class="campo"><label for="f-desc">Descrição</label>
        <input id="f-desc" type="text" autocomplete="off" placeholder="Ex.: mercado, farmácia" value="${esc(preset.descricao ?? "")}"></div>
      <div id="f-escolhas">${escolhas()}</div>
      <div class="campo"><label for="f-data">Data</label>
        <input id="f-data" type="date" value="${preset.data ?? L.hojeISO()}"></div>
      <p class="erro" id="f-erro"></p>
      <button class="salvar" data-acao="salvar">${f.tipo === "despesa" ? "Salvar despesa" : "Salvar receita"}</button>`,
    acao: async (a, alvo) => {
      const v = alvo.dataset.valor;
      const atualizar = () => {
        const nova = document.getElementById("f-nova")?.value ?? "";
        document.getElementById("f-escolhas").innerHTML = escolhas();
        document.getElementById("f-nova").value = nova;
        rolarSelecionados(document.getElementById("f-escolhas"));
        for (const b of folha.el.querySelectorAll('[data-acao="tipo"]')) b.setAttribute("aria-pressed", String(b.dataset.valor === f.tipo));
        folha.el.querySelector('[data-acao="salvar"]').textContent = f.tipo === "despesa" ? "Salvar despesa" : "Salvar receita";
      };
      if (a === "tipo") { f.tipo = v; atualizar(); }
      if (a === "conta") { f.contaId = Number(v); f.parcelas = 1; atualizar(); }
      if (a === "cat") { f.categoriaId = f.categoriaId === Number(v) ? null : Number(v); atualizar(); }
      if (a === "cat-nova") {
        f.categoriaId = f.categoriaId === "nova" ? null : "nova"; atualizar();
        if (f.categoriaId === "nova") document.getElementById("f-nova").focus();
      }
      if (a === "parc") { f.parcelas = Math.min(48, Math.max(1, f.parcelas + Number(v))); atualizar(); }
      if (a === "salvar") await salvar(alvo);
    },
  });
  if (!preset.valor) setTimeout(() => document.getElementById("f-valor")?.focus(), 280);

  async function salvar(botao) {
    const erro = document.getElementById("f-erro");
    erro.textContent = "";
    const valor = L.centavosDeTexto(document.getElementById("f-valor").value);
    const data = document.getElementById("f-data").value || L.hojeISO();
    const conta = ctx.estado.contasMap.get(f.contaId);
    const parcelas = conta.tipo === "cartao" && f.tipo === "despesa" ? f.parcelas : 1;
    if (!(valor > 0)) { erro.textContent = "Informe o valor, por exemplo 85,90."; return; }
    botao.disabled = true;
    botao.textContent = "Salvando…";
    try {
      let categoriaId = f.categoriaId;
      if (categoriaId === "nova") {
        categoriaId = (await ctx.api.criarCategoria(document.getElementById("f-nova").value)).id;
        await ctx.recarregarCadastros();
      }
      const linhas = L.montarLancamentos({ data, valorCentavos: valor, tipo: f.tipo, conta, categoriaId,
        descricao: document.getElementById("f-desc").value.trim(), parcelas, autor: ctx.estado.nome,
        compraId: parcelas > 1 ? crypto.randomUUID().replace(/-/g, "") : null });
      await ctx.api.inserirLancamentos(linhas);
      guardar("ultima-conta", conta.id);
      fecharFolha();
      const mesDoLanc = linhas[0].fatura ?? L.mesDe(data);
      aviso(`${f.tipo === "despesa" ? "Despesa" : "Receita"} de ${L.brl(valor)} salva${parcelas > 1 ? ` em ${parcelas}x` : ""}`
        + (mesDoLanc !== ctx.estado.mes ? ` (entra em ${L.nomeMes(mesDoLanc, true)})` : ""));
      ctx.recarregar();
    } catch (e) {
      erro.textContent = e.message || "Não consegui salvar. Tente de novo.";
      botao.disabled = false;
      botao.textContent = f.tipo === "despesa" ? "Salvar despesa" : "Salvar receita";
    }
  }
}
