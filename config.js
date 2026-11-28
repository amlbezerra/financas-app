// Projetos do Supabase de cada pessoa. O app escolhe pelo endereço:
//   .../financas-app/         -> principal (Marcio)
//   .../financas-app/kelly/   -> Kelly
// A "Publishable key" pode ficar no código: ela é pública por natureza.
// Quem protege os dados é o login e as regras de acesso do banco de cada um.
// NUNCA coloque aqui a "secret key" nem a "service_role".
const PERFIS = {
  principal: {
    nome: "Finanças da Casa",
    url: "https://twukqztkrowdflghhfez.supabase.co",
    chave: "sb_publishable_tYfbtHFHnQZy3tkcPH-_qA_6xf9gYRB",
    streamlit: "https://minhas-financas-mkmc.streamlit.app",
  },
  kelly: {
    nome: "Minhas Finanças",
    url: "COLE_AQUI_O_ENDERECO_DO_PROJETO_DELA",
    chave: "COLE_AQUI_A_PUBLISHABLE_KEY_DELA",
    streamlit: null,
  },
};

const caminho = globalThis.location?.pathname ?? "";
export const PERFIL = /\/kelly(\/|$)/.test(caminho) ? "kelly" : "principal";
export const NOME_APP = PERFIS[PERFIL].nome;
export const SUPABASE_URL = PERFIS[PERFIL].url;
export const SUPABASE_KEY = PERFIS[PERFIL].chave;
export const STREAMLIT = PERFIS[PERFIL].streamlit;
/** Prefixo da memória local, para os dois apps não misturarem nada no mesmo aparelho. */
export const PREFIXO = PERFIL === "principal" ? "fc:" : `fc-${PERFIL}:`;
/** Ícone do perfil (o da Kelly é um ipê-roxo). */
export const ICONE = new URL(PERFIL === "principal" ? "icons/icon-192.png" : `icons/${PERFIL}-192.png`, import.meta.url).href;
