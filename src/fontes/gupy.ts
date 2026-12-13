import type { VagaBruta } from "../core/tipos.js";
import { limparHtml } from "./html.js";
import type { AdaptadorFonte, FetchFn } from "./tipos.js";

/**
 * Gupy: busca aberta do portal de vagas (`portal.gupy.io`), sem login.
 * Não é API oficial documentada (a da Gupy é para empresas, com token), então o
 * formato pode mudar sem aviso. Por isso o adaptador lança erro quando a resposta
 * tem vagas mas nenhuma com data legível: assim a mudança aparece em `errosFontes`
 * em vez de a fonte ficar vazia em silêncio.
 *
 * `GET https://portal.gupy.io/api/job-search/jobs?jobName=<termo>&offset=N&limit=100`
 * devolve `{ data: [...], pagination: {...} }`. Offset a partir de 10.000 dá HTTP 400.
 */

const URL_BUSCA = "https://portal.gupy.io/api/job-search/jobs";
const LIMITE_POR_PAGINA = 100;
const MAX_PAGINAS_PADRAO = 3;

interface VagaGupy {
  id?: number | string;
  name?: string;
  description?: string;
  careerPageName?: string;
  jobUrl?: string;
  publishedDate?: string;
  publishedAt?: string;
  city?: string;
  state?: string;
  workplaceType?: string;
  isRemoteWork?: boolean;
  type?: string;
}

export interface OpcoesGupy {
  fetchFn?: FetchFn;
  /** Máximo de páginas (de 100 vagas) por termo, por execução. */
  maxPaginas?: number;
  /** Recebe uma linha por termo com quantas vagas vieram e quantas estão na janela. */
  log?: (mensagem: string) => void;
}

/** Tipos de contratação da Gupy em texto que o `normalizarVaga` reconhece. */
const TIPOS: Record<string, string> = {
  vacancy_type_effective: "Efetivo CLT",
  vacancy_legal_entity: "PJ",
  vacancy_type_internship: "Estágio",
  vacancy_type_apprentice: "Jovem aprendiz",
  vacancy_type_temporary: "Temporário",
  vacancy_type_associate: "Associado",
  vacancy_type_talent_pool: "Banco de talentos",
  vacancy_type_autonomous: "Autônomo",
  vacancy_type_freelancer: "Freelancer",
  vacancy_type_lecturer: "Docente",
  vacancy_type_trainee: "Trainee",
  vacancy_type_summer: "Summer job",
};

function texto(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim();
  return limpo ? limpo : null;
}

function extrairLocal(vaga: VagaGupy): string | null {
  const partes = [texto(vaga.city), texto(vaga.state)].filter((p): p is string => Boolean(p));
  return partes.length > 0 ? partes.join(" - ") : null;
}

function extrairModalidade(vaga: VagaGupy): string | null {
  const tipo = texto(vaga.workplaceType);
  if (tipo) return tipo;
  return vaga.isRemoteWork === true ? "remote" : null;
}

function extrairData(vaga: VagaGupy): Date | null {
  const bruto = texto(vaga.publishedDate) ?? texto(vaga.publishedAt);
  if (!bruto) return null;
  const data = new Date(bruto);
  return Number.isNaN(data.getTime()) ? null : data;
}

/** Converte uma vaga da Gupy; `null` quando falta algo essencial ou é de empresa confidencial. */
export function converterVagaGupy(vaga: VagaGupy, data: Date): VagaBruta | null {
  const id = vaga.id === undefined || vaga.id === null ? null : String(vaga.id).trim();
  const titulo = texto(vaga.name);
  const url = texto(vaga.jobUrl);
  if (!id || !titulo || !url) return null;

  const empresa = texto(vaga.careerPageName);
  if (empresa?.toLowerCase() === "confidencial") return null;

  const tipo = texto(vaga.type);
  const labels = tipo ? [TIPOS[tipo] ?? tipo] : [];

  return {
    fonte: "gupy",
    origem: "portal",
    idExterno: id,
    titulo,
    empresa,
    descricao: vaga.description ? limparHtml(vaga.description) : "",
    url,
    local: extrairLocal(vaga),
    labels,
    modalidadeBruta: extrairModalidade(vaga),
    publicadaEm: data.toISOString(),
  };
}

/** Cria um adaptador que busca cada termo no portal da Gupy. */
export function criarFonteGupy(termos: readonly string[], opcoes: OpcoesGupy = {}): AdaptadorFonte {
  const fetchFn: FetchFn = opcoes.fetchFn ?? fetch;
  const maxPaginas = opcoes.maxPaginas ?? MAX_PAGINAS_PADRAO;

  return {
    nome: "gupy:portal",
    async buscar(desde: Date): Promise<VagaBruta[]> {
      const limiteMs = desde.getTime();
      const vistas = new Set<string>();
      const vagas: VagaBruta[] = [];
      let linhas = 0;
      let linhasComData = 0;

      for (const termo of termos) {
        let linhasTermo = 0;
        let naJanelaTermo = 0;
        let maisRecente: Date | null = null;
        for (let pagina = 0; pagina < maxPaginas; pagina++) {
          const params = new URLSearchParams({
            jobName: termo,
            offset: String(pagina * LIMITE_POR_PAGINA),
            limit: String(LIMITE_POR_PAGINA),
          });
          const resposta = await fetchFn(`${URL_BUSCA}?${params.toString()}`, {
            headers: { Accept: "application/json", "User-Agent": "radar-vagas" },
          });
          if (!resposta.ok) {
            throw new Error(`Gupy ("${termo}") retornou HTTP ${resposta.status}`);
          }

          const corpo: unknown = await resposta.json();
          const dados =
            typeof corpo === "object" && corpo !== null && "data" in corpo
              ? (corpo as { data: unknown }).data
              : undefined;
          if (!Array.isArray(dados)) {
            throw new Error(`Gupy ("${termo}") mudou o formato: resposta sem a lista "data"`);
          }

          for (const item of dados as VagaGupy[]) {
            linhas++;
            linhasTermo++;
            const data = extrairData(item);
            if (!data) continue;
            linhasComData++;
            if (!maisRecente || data > maisRecente) maisRecente = data;
            if (data.getTime() < limiteMs) continue;
            naJanelaTermo++;

            const vaga = converterVagaGupy(item, data);
            if (!vaga || vistas.has(vaga.idExterno)) continue;
            vistas.add(vaga.idExterno);
            vagas.push(vaga);
          }

          if (dados.length < LIMITE_POR_PAGINA) break;
        }
        opcoes.log?.(
          `[gupy] "${termo}": ${linhasTermo} vaga(s) na resposta, ${naJanelaTermo} na janela` +
            (maisRecente ? `, mais recente ${maisRecente.toISOString()}` : ""),
        );
      }

      if (linhas > 0 && linhasComData === 0) {
        throw new Error("Gupy mudou o formato: nenhuma vaga com data de publicação legível");
      }

      return vagas;
    },
  };
}

export function criarFontesGupy(
  termos: readonly string[],
  opcoes: OpcoesGupy = {},
): AdaptadorFonte[] {
  return termos.length > 0 ? [criarFonteGupy(termos, opcoes)] : [];
}
