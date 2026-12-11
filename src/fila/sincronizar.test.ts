import { describe, expect, it } from "vitest";
import type { Logger } from "../jobs/logger.js";
import type { Candidatura, RepositorioVagas, VagaSalva } from "../store/tipos.js";
import { ARQUIVO_CANDIDATURAS, ARQUIVO_FILA, type FilaDuet } from "./formato.js";
import type { ClienteRepoFila } from "./repositorio.js";
import { CHAVE_HASH_FILA, sincronizarFila } from "./sincronizar.js";

const loggerMudo: Logger = { info: () => {}, warn: () => {}, error: () => {} };

function clienteEmMemoria(inicial: Record<string, string> = {}) {
  const arquivos = new Map(
    Object.entries(inicial).map(([k, v]) => [k, { conteudo: v, sha: "s0" }]),
  );
  const gravacoes: Array<{ caminho: string; sha?: string }> = [];
  const cliente: ClienteRepoFila = {
    lerArquivo: (caminho) => Promise.resolve(arquivos.get(caminho) ?? null),
    gravarArquivo: (caminho, conteudo, _msg, sha) => {
      gravacoes.push({ caminho, sha });
      arquivos.set(caminho, { conteudo, sha: `s${gravacoes.length}` });
      return Promise.resolve();
    },
  };
  return { cliente, arquivos, gravacoes };
}

/** Só o que sincronizarFila usa do repositório. */
function repoFalso(fila: VagaSalva[]) {
  const estado = new Map<string, string>();
  const registradas: Candidatura[][] = [];
  const consultas: Array<{ desde: Date; limite: number }> = [];
  const repo = {
    listarFila: (desde: Date, limite: number) => {
      consultas.push({ desde, limite });
      return fila;
    },
    registrarCandidaturas: (lista: readonly Candidatura[]) => {
      registradas.push([...lista]);
      return { alteradas: lista.length, aplicadas: lista.filter((c) => c.vagaId).length };
    },
    lerEstado: (chave: string) => estado.get(chave) ?? null,
    gravarEstado: (chave: string, valor: string) => {
      estado.set(chave, valor);
    },
  } as unknown as RepositorioVagas;
  return { repo, estado, registradas, consultas };
}

const VAGA = {
  id: "lever:neon:1",
  fonte: "lever",
  origem: "neon",
  url: "https://jobs.lever.co/neon/1",
  titulo: "Dev Júnior",
  empresa: "Neon",
  descricao: "",
  labels: [],
  local: null,
  nivel: "junior",
  modalidade: "remoto",
  contrato: "clt",
  publicadaEm: "2026-12-10T10:00:00.000Z",
  coletadaEm: "2026-12-10T12:00:00.000Z",
  perfil: "dev",
  score: 70,
  motivos: [],
} satisfies VagaSalva;

const AGORA = new Date("2026-12-11T11:00:00Z");

describe("sincronizarFila", () => {
  it("na primeira vez cria candidaturas.json vazio e publica a fila", async () => {
    const { cliente, arquivos, gravacoes } = clienteEmMemoria();
    const { repo, consultas, estado } = repoFalso([VAGA]);

    const r = await sincronizarFila({
      cliente,
      repo,
      perfis: {},
      dias: 7,
      tamanho: 20,
      agora: AGORA,
      logger: loggerMudo,
    });

    expect(r).toMatchObject({ vagasNaFila: 1, filaPublicada: true, candidaturasAlteradas: 0 });
    expect(arquivos.get(ARQUIVO_CANDIDATURAS)?.conteudo).toBe("[]\n");
    const fila = JSON.parse(arquivos.get(ARQUIVO_FILA)?.conteudo ?? "") as FilaDuet;
    expect(fila.vagas.map((v) => v.id)).toEqual(["lever:neon:1"]);
    expect(gravacoes.map((g) => g.caminho)).toEqual([ARQUIVO_CANDIDATURAS, ARQUIVO_FILA]);
    expect(consultas).toEqual([{ desde: new Date("2026-12-04T11:00:00Z"), limite: 20 }]);
    expect(estado.get(CHAVE_HASH_FILA)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("importa candidaturas antes de montar a fila e não republica fila igual", async () => {
    const candidaturas = JSON.stringify([
      {
        url: "https://jobs.lever.co/neon/1",
        vagaId: "lever:neon:1",
        titulo: "Dev Júnior",
        empresa: "Neon",
        site: "lever",
        status: "enviada",
        data: "2026-12-11T10:00:00Z",
      },
      { url: "ruim" },
    ]);
    const { cliente, gravacoes, arquivos } = clienteEmMemoria({
      [ARQUIVO_CANDIDATURAS]: candidaturas,
      [ARQUIVO_FILA]: "{}",
    });
    const { repo, registradas } = repoFalso([VAGA]);
    const opcoes = {
      cliente,
      repo,
      perfis: {},
      dias: 7,
      tamanho: 20,
      agora: AGORA,
      logger: loggerMudo,
    };

    const r1 = await sincronizarFila(opcoes);
    expect(r1).toMatchObject({ candidaturasAlteradas: 1, aplicadas: 1, candidaturasInvalidas: 1 });
    expect(registradas[0]?.map((c) => c.vagaId)).toEqual(["lever:neon:1"]);
    // atualiza fila.json existente usando o sha lido
    expect(gravacoes).toEqual([{ caminho: ARQUIVO_FILA, sha: "s0" }]);

    const r2 = await sincronizarFila({ ...opcoes, agora: new Date("2026-12-11T11:15:00Z") });
    expect(r2.filaPublicada).toBe(false);
    expect(gravacoes).toHaveLength(1);

    // fila.json apagado no repo: republica mesmo sem mudança
    arquivos.delete(ARQUIVO_FILA);
    const r3 = await sincronizarFila(opcoes);
    expect(r3.filaPublicada).toBe(true);
    expect(gravacoes.at(-1)).toEqual({ caminho: ARQUIVO_FILA, sha: undefined });
  });
});
