import { describe, expect, it } from "vitest";
import type { Logger } from "../jobs/logger.js";
import type { Candidatura, RepositorioVagas, VagaSalva } from "../store/tipos.js";
import { ARQUIVO_CANDIDATURAS, ARQUIVO_FILA, type FilaDuet } from "./formato.js";
import { ErroConflito, type ClienteRepoFila } from "./repositorio.js";
import { CHAVE_HASH_FILA, sincronizarFila } from "./sincronizar.js";

const loggerMudo: Logger = { info: () => {}, warn: () => {}, error: () => {} };

function clienteEmMemoria(inicial: Record<string, string> = {}) {
  const arquivos = new Map(
    Object.entries(inicial).map(([k, v]) => [k, { conteudo: v, sha: "s0" }]),
  );
  const gravacoes: Array<{ caminho: string; sha?: string }> = [];
  let conflitoEm: string | null = null;
  const cliente: ClienteRepoFila = {
    lerArquivo: (caminho) => Promise.resolve(arquivos.get(caminho) ?? null),
    gravarArquivo: (caminho, conteudo, _msg, sha) => {
      if (caminho === conflitoEm) return Promise.reject(new ErroConflito(caminho));
      gravacoes.push({ caminho, sha });
      arquivos.set(caminho, { conteudo, sha: `s${gravacoes.length}` });
      return Promise.resolve();
    },
  };
  return {
    cliente,
    arquivos,
    gravacoes,
    simularConflito: (caminho: string) => {
      conflitoEm = caminho;
    },
  };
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
    buscarPorId: (id: string) => (id === VAGA.id ? VAGA : null),
    registrarCandidaturas: (lista: readonly Candidatura[]) => {
      registradas.push([...lista]);
      return {
        alteradas: lista.length,
        aplicadas: lista.filter((c) => c.status === "enviada").length,
      };
    },
    lerEstado: (chave: string) => estado.get(chave) ?? null,
    gravarEstado: (chave: string, valor: string) => {
      estado.set(chave, valor);
    },
  } as unknown as RepositorioVagas;
  return { repo, estado, registradas, consultas };
}

const AGORA = new Date("2026-12-11T06:00:00Z");
const base = { dias: 7, tamanho: 20, agora: AGORA, logger: loggerMudo };

describe("sincronizarFila", () => {
  it("na primeira vez cria candidaturas.json vazio e publica a fila", async () => {
    const { cliente, arquivos, gravacoes } = clienteEmMemoria();
    const { repo, consultas, estado } = repoFalso([VAGA]);

    const r = await sincronizarFila({ ...base, cliente, repo });

    expect(r).toMatchObject({ vagasNaFila: 1, filaPublicada: true, candidaturasAlteradas: 0 });
    expect(arquivos.get(ARQUIVO_CANDIDATURAS)?.conteudo).toBe("[]\n");
    const fila = JSON.parse(arquivos.get(ARQUIVO_FILA)?.conteudo ?? "") as FilaDuet;
    expect(fila.vagas).toEqual([
      {
        id: VAGA.id,
        titulo: VAGA.titulo,
        empresa: VAGA.empresa,
        url: VAGA.url,
        perfil: "dev",
        email: null,
      },
    ]);
    expect(gravacoes.map((g) => g.caminho)).toEqual([ARQUIVO_CANDIDATURAS, ARQUIVO_FILA]);
    expect(consultas).toEqual([{ desde: new Date("2026-12-04T06:00:00Z"), limite: 20 }]);
    expect(estado.get(CHAVE_HASH_FILA)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("importa com os dados da vaga, esvazia o arquivo (mantendo malformadas) e não republica fila igual", async () => {
    const malformada = { vagaId: "lever:neon:1", status: "aplicada" };
    const { cliente, arquivos, gravacoes } = clienteEmMemoria({
      [ARQUIVO_CANDIDATURAS]: JSON.stringify([
        { vagaId: "lever:neon:1", status: "enviada", via: "email" },
        { vagaId: "nao-existe", status: "enviada" },
        malformada,
      ]),
      [ARQUIVO_FILA]: "{}",
    });
    const { repo, registradas } = repoFalso([VAGA]);

    const r1 = await sincronizarFila({ ...base, cliente, repo });
    expect(r1).toMatchObject({ candidaturasAlteradas: 1, aplicadas: 1, candidaturasInvalidas: 1 });
    expect(registradas[0]).toEqual([
      {
        url: VAGA.url,
        vagaId: VAGA.id,
        titulo: VAGA.titulo,
        empresa: VAGA.empresa,
        site: "email",
        status: "enviada",
        motivo: null,
        data: AGORA.toISOString(),
      },
    ]);
    expect(JSON.parse(arquivos.get(ARQUIVO_CANDIDATURAS)?.conteudo ?? "")).toEqual([malformada]);
    expect(gravacoes).toEqual([
      { caminho: ARQUIVO_CANDIDATURAS, sha: "s0" },
      { caminho: ARQUIVO_FILA, sha: "s0" },
    ]);

    const r2 = await sincronizarFila({ ...base, cliente, repo });
    expect(r2.filaPublicada).toBe(false);
    expect(gravacoes).toHaveLength(2);

    // fila.json apagado no repo: republica mesmo sem mudança
    arquivos.delete(ARQUIVO_FILA);
    expect((await sincronizarFila({ ...base, cliente, repo })).filaPublicada).toBe(true);
    expect(gravacoes.at(-1)).toEqual({ caminho: ARQUIVO_FILA, sha: undefined });
  });

  it("conflito ao esvaziar (Duet gravando) não é erro; JSON quebrado é erro mas a fila sai", async () => {
    const conflito = clienteEmMemoria({
      [ARQUIVO_CANDIDATURAS]: JSON.stringify([{ vagaId: "lever:neon:1", status: "enviada" }]),
    });
    conflito.simularConflito(ARQUIVO_CANDIDATURAS);
    const r = await sincronizarFila({
      ...base,
      cliente: conflito.cliente,
      repo: repoFalso([VAGA]).repo,
    });
    expect(r).toMatchObject({ aplicadas: 1, filaPublicada: true });

    const quebrado = clienteEmMemoria({ [ARQUIVO_CANDIDATURAS]: "[{" });
    await expect(
      sincronizarFila({ ...base, cliente: quebrado.cliente, repo: repoFalso([VAGA]).repo }),
    ).rejects.toThrow(/JSON válido/);
    expect(quebrado.arquivos.has(ARQUIVO_FILA)).toBe(true);
  });
});
