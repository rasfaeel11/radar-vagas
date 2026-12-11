import { createHash } from "node:crypto";
import type { Perfil } from "../core/tipos.js";
import { criarLoggerConsole, type Logger } from "../jobs/logger.js";
import type { RepositorioVagas } from "../store/tipos.js";
import { ARQUIVO_CANDIDATURAS, ARQUIVO_FILA, lerCandidaturas, montarFila } from "./formato.js";
import type { ClienteRepoFila } from "./repositorio.js";

export const CHAVE_HASH_FILA = "fila_hash";

const DIA_MS = 24 * 60 * 60 * 1000;

export interface OpcoesSincronizarFila {
  cliente: ClienteRepoFila;
  repo: RepositorioVagas;
  perfis: Readonly<Record<string, Perfil>>;
  /** Só entram vagas coletadas nos últimos N dias. */
  dias: number;
  /** Máximo de vagas na fila. */
  tamanho: number;
  agora?: Date;
  logger?: Logger;
}

export interface ResultadoSincronizarFila {
  candidaturasAlteradas: number;
  aplicadas: number;
  candidaturasInvalidas: number;
  vagasNaFila: number;
  /** `false` quando a fila não mudou desde a última publicação. */
  filaPublicada: boolean;
}

/**
 * Sincroniza com o repositório privado do Duet, nesta ordem:
 * 1. importa candidaturas.json (cria vazio se não existir), para as vagas já
 *    tentadas saírem da fila;
 * 2. publica fila.json, só se as vagas ou os perfis mudaram (ou o arquivo sumiu).
 */
export async function sincronizarFila(
  opcoes: OpcoesSincronizarFila,
): Promise<ResultadoSincronizarFila> {
  const agora = opcoes.agora ?? new Date();
  const logger = opcoes.logger ?? criarLoggerConsole();
  const { cliente, repo } = opcoes;

  let candidaturasAlteradas = 0;
  let aplicadas = 0;
  let candidaturasInvalidas = 0;

  const arquivoCandidaturas = await cliente.lerArquivo(ARQUIVO_CANDIDATURAS);
  if (arquivoCandidaturas === null) {
    await cliente.gravarArquivo(
      ARQUIVO_CANDIDATURAS,
      "[]\n",
      "chore: cria candidaturas.json vazio",
    );
    logger.info(`[fila] ${ARQUIVO_CANDIDATURAS} criado vazio`);
  } else {
    const leitura = lerCandidaturas(arquivoCandidaturas.conteudo);
    candidaturasInvalidas = leitura.invalidas.length;
    for (const { indice, erro } of leitura.invalidas) {
      logger.warn(`[fila] candidatura #${indice} ignorada: ${erro}`);
    }
    const registro = repo.registrarCandidaturas(leitura.validas);
    candidaturasAlteradas = registro.alteradas;
    aplicadas = registro.aplicadas;
  }

  const vagas = repo.listarFila(new Date(agora.getTime() - opcoes.dias * DIA_MS), opcoes.tamanho);
  const fila = montarFila(vagas, opcoes.perfis, agora);
  const hash = createHash("sha256")
    .update(JSON.stringify({ vagas: fila.vagas, perfis: fila.perfis }))
    .digest("hex");

  // Republica também se fila.json sumiu do repo (apagado ou repo recriado).
  const atual = await cliente.lerArquivo(ARQUIVO_FILA);
  let filaPublicada = false;
  if (atual === null || repo.lerEstado(CHAVE_HASH_FILA) !== hash) {
    await cliente.gravarArquivo(
      ARQUIVO_FILA,
      `${JSON.stringify(fila, null, 2)}\n`,
      `chore: fila com ${fila.vagas.length} vaga(s)`,
      atual?.sha,
    );
    repo.gravarEstado(CHAVE_HASH_FILA, hash);
    filaPublicada = true;
  }

  logger.info(
    `[fila] candidaturas: ${candidaturasAlteradas} nova(s)/alterada(s), ${aplicadas} marcada(s) como apliquei, ` +
      `${candidaturasInvalidas} inválida(s); fila: ${fila.vagas.length} vaga(s)${filaPublicada ? " publicada" : " sem mudança"}`,
  );

  return {
    candidaturasAlteradas,
    aplicadas,
    candidaturasInvalidas,
    vagasNaFila: fila.vagas.length,
    filaPublicada,
  };
}
