import { createHash } from "node:crypto";
import { criarLoggerConsole, type Logger } from "../jobs/logger.js";
import type { Candidatura, RepositorioVagas } from "../store/tipos.js";
import { ARQUIVO_CANDIDATURAS, ARQUIVO_FILA, lerCandidaturas, montarFila } from "./formato.js";
import { ErroConflito, type ClienteRepoFila } from "./repositorio.js";

export const CHAVE_HASH_FILA = "fila_hash";

const DIA_MS = 24 * 60 * 60 * 1000;

export interface OpcoesSincronizarFila {
  cliente: ClienteRepoFila;
  repo: RepositorioVagas;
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

interface ResultadoImportacao {
  alteradas: number;
  aplicadas: number;
  invalidas: number;
}

/**
 * Importa candidaturas.json e o esvazia, para o Duet sempre ler e escrever um
 * arquivo pequeno (o histórico fica no banco). Entradas malformadas continuam no
 * arquivo. Se o Duet gravar entre a leitura e o esvaziamento, o GitHub recusa
 * (sha velho) e a importação se repete no próximo ciclo; o upsert é idempotente.
 */
async function importarCandidaturas(
  cliente: ClienteRepoFila,
  repo: RepositorioVagas,
  agora: Date,
  logger: Logger,
): Promise<ResultadoImportacao> {
  const arquivo = await cliente.lerArquivo(ARQUIVO_CANDIDATURAS);
  if (arquivo === null) {
    await cliente.gravarArquivo(ARQUIVO_CANDIDATURAS, "[]\n", "chore: cria candidaturas.json");
    logger.info(`[fila] ${ARQUIVO_CANDIDATURAS} criado vazio`);
    return { alteradas: 0, aplicadas: 0, invalidas: 0 };
  }

  const leitura = lerCandidaturas(arquivo.conteudo);
  for (const { indice, erro } of leitura.invalidas) {
    logger.warn(`[fila] candidatura #${indice} malformada (fica no arquivo): ${erro}`);
  }

  const candidaturas: Candidatura[] = [];
  for (const entrada of leitura.validas) {
    const vaga = repo.buscarPorId(entrada.vagaId);
    if (!vaga) {
      logger.warn(`[fila] candidatura descartada: vaga ${entrada.vagaId} não existe no banco`);
      continue;
    }
    candidaturas.push({
      url: vaga.url,
      vagaId: vaga.id,
      titulo: vaga.titulo,
      empresa: vaga.empresa,
      site: entrada.via ?? vaga.fonte,
      status: entrada.status,
      motivo: entrada.motivo,
      data: entrada.data ?? agora.toISOString(),
    });
  }
  const registro = repo.registrarCandidaturas(candidaturas);

  if (leitura.validas.length > 0) {
    const restantes = leitura.invalidas.map((i) => i.bruto);
    try {
      await cliente.gravarArquivo(
        ARQUIVO_CANDIDATURAS,
        `${JSON.stringify(restantes, null, 2)}\n`,
        `chore: importa ${leitura.validas.length} candidatura(s)`,
        arquivo.sha,
      );
    } catch (erro) {
      if (!(erro instanceof ErroConflito)) throw erro;
      logger.warn(
        `[fila] ${ARQUIVO_CANDIDATURAS} mudou durante a importação; esvazio no próximo ciclo`,
      );
    }
  }

  return { ...registro, invalidas: leitura.invalidas.length };
}

/**
 * Sincroniza com o repositório privado do Duet:
 * 1. importa (e esvazia) candidaturas.json, para as vagas já tentadas saírem da fila;
 * 2. publica fila.json, só se as vagas mudaram (ou o arquivo sumiu).
 *
 * Uma falha na importação não impede a publicação da fila; o erro é relançado no fim.
 */
export async function sincronizarFila(
  opcoes: OpcoesSincronizarFila,
): Promise<ResultadoSincronizarFila> {
  const agora = opcoes.agora ?? new Date();
  const logger = opcoes.logger ?? criarLoggerConsole();
  const { cliente, repo } = opcoes;

  let importacao: ResultadoImportacao = { alteradas: 0, aplicadas: 0, invalidas: 0 };
  let erroImportacao: unknown = null;
  try {
    importacao = await importarCandidaturas(cliente, repo, agora, logger);
  } catch (erro) {
    erroImportacao = erro;
    logger.error(`[fila] falha ao importar ${ARQUIVO_CANDIDATURAS}`, erro);
  }

  const vagas = repo.listarFila(new Date(agora.getTime() - opcoes.dias * DIA_MS), opcoes.tamanho);
  const fila = montarFila(vagas, agora);
  const hash = createHash("sha256").update(JSON.stringify(fila.vagas)).digest("hex");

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
    `[fila] candidaturas: ${importacao.alteradas} nova(s)/alterada(s), ${importacao.aplicadas} marcada(s) como apliquei, ` +
      `${importacao.invalidas} malformada(s); fila: ${fila.vagas.length} vaga(s)${filaPublicada ? " publicada" : " sem mudança"}`,
  );

  if (erroImportacao) throw erroImportacao;

  return {
    candidaturasAlteradas: importacao.alteradas,
    aplicadas: importacao.aplicadas,
    candidaturasInvalidas: importacao.invalidas,
    vagasNaFila: fila.vagas.length,
    filaPublicada,
  };
}
