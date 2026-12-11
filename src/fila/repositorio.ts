import type { FetchFn } from "../fontes/tipos.js";

/**
 * Cliente mínimo da API de conteúdo do GitHub para o repositório privado da fila.
 * Usa um token fine-grained com "Contents: read and write" só nesse repositório.
 */

/** O arquivo mudou desde a leitura (sha antigo): alguém gravou no meio. */
export class ErroConflito extends Error {
  constructor(caminho: string) {
    super(`GitHub PUT ${caminho}: arquivo alterado desde a leitura (HTTP 409)`);
    this.name = "ErroConflito";
  }
}

export interface ArquivoRemoto {
  conteudo: string;
  sha: string;
}

export interface ClienteRepoFila {
  /** `null` se o arquivo não existir. */
  lerArquivo(caminho: string): Promise<ArquivoRemoto | null>;
  /** Cria (sem `sha`) ou atualiza (com o `sha` lido) o arquivo. Lança `ErroConflito` se o sha estiver velho. */
  gravarArquivo(caminho: string, conteudo: string, mensagem: string, sha?: string): Promise<void>;
}

export interface OpcoesClienteRepoFila {
  /** "dono/repositorio" */
  repo: string;
  token: string;
  fetchFn?: FetchFn;
}

interface RespostaConteudo {
  sha: string;
  content?: string;
  encoding?: string;
}

export function criarClienteRepoFila(opcoes: OpcoesClienteRepoFila): ClienteRepoFila {
  const fetchFn = opcoes.fetchFn ?? fetch;
  if (!/^[\w.-]+\/[\w.-]+$/.test(opcoes.repo)) {
    throw new Error(`FILA_REPO inválido: use "dono/repositorio"`);
  }

  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${opcoes.token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "radar-vagas",
  };
  const url = (caminho: string) =>
    `https://api.github.com/repos/${opcoes.repo}/contents/${caminho
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;

  return {
    async lerArquivo(caminho) {
      const resposta = await fetchFn(url(caminho), { headers });
      if (resposta.status === 404) return null;
      if (!resposta.ok) {
        throw new Error(`GitHub GET ${caminho}: HTTP ${resposta.status}`);
      }
      const dados = (await resposta.json()) as RespostaConteudo;
      if (dados.encoding !== "base64" || dados.content === undefined) {
        throw new Error(`GitHub GET ${caminho}: conteúdo indisponível (arquivo grande demais?)`);
      }
      return {
        conteudo: Buffer.from(dados.content, "base64").toString("utf8"),
        sha: dados.sha,
      };
    },

    async gravarArquivo(caminho, conteudo, mensagem, sha) {
      const resposta = await fetchFn(url(caminho), {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: mensagem,
          content: Buffer.from(conteudo, "utf8").toString("base64"),
          ...(sha ? { sha } : {}),
        }),
      });
      if (resposta.status === 409) throw new ErroConflito(caminho);
      if (!resposta.ok) {
        throw new Error(`GitHub PUT ${caminho}: HTTP ${resposta.status}`);
      }
    },
  };
}
