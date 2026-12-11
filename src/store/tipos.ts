import type { VagaVista } from "../core/deduplicar.js";
import type { Contrato, Modalidade, Nivel, NomeFonte, Vaga } from "../core/tipos.js";

export type TipoAcao = "apliquei" | "descartar";

export interface VagaParaSalvar {
  vaga: Vaga;
  /** Nome do perfil escolhido ("dev", "suporte") ou `null` se não passou no filtro. */
  perfil: string | null;
  score: number | null;
  motivos: string[];
}

export interface VagaSalva {
  id: string;
  fonte: NomeFonte;
  origem: string;
  url: string;
  titulo: string;
  empresa: string;
  descricao: string;
  labels: string[];
  local: string | null;
  nivel: Nivel;
  modalidade: Modalidade;
  contrato: Contrato;
  publicadaEm: string;
  coletadaEm: string;
  perfil: string | null;
  score: number | null;
  motivos: string[];
}

export interface ResumoPorFonte {
  fonte: NomeFonte;
  recebidas: number;
  aplicadas: number;
  descartadas: number;
}

export type StatusCandidatura = "enviada" | "manual" | "falhou" | "pulada";

/** Uma candidatura registrada pelo Claude Duet em `candidaturas.json`. */
export interface Candidatura {
  /** URL da vaga (chave: uma candidatura por URL). */
  url: string;
  /** ID da vaga no radar-vagas quando veio da fila; `null` para LinkedIn e outros sites. */
  vagaId: string | null;
  titulo: string;
  empresa: string;
  /** Onde se candidatou ("linkedin", "greenhouse", "gupy", ...). */
  site: string;
  status: StatusCandidatura;
  /** Por que ficou manual, falhou ou foi pulada. */
  motivo: string | null;
  /** ISO 8601. */
  data: string;
}

export interface ResultadoRegistroCandidaturas {
  /** Candidaturas novas ou com status alterado. */
  alteradas: number;
  /** Vagas da fila marcadas como `apliquei` em `acoes`. */
  aplicadas: number;
}

export interface RepositorioVagas {
  salvarVagas(entradas: readonly VagaParaSalvar[], coletadaEm: Date): number;
  listarVistasRecentes(desde: Date): VagaVista[];
  listarNaoEnviadas(perfil: string, desde: Date, limite?: number): VagaSalva[];
  buscarPorId(vagaId: string): VagaSalva | null;
  registrarEnvio(vagaId: string, perfil: string, enviadoEm: Date, messageId?: number): void;
  registrarAcao(vagaId: string, acao: TipoAcao, data: Date): void;
  resumoSemana(desde: Date): ResumoPorFonte[];
  /**
   * Fila de candidatura do Duet: vagas que passaram no filtro (com perfil), coletadas
   * desde `desde`, sem ação no Telegram e sem candidatura registrada, por score.
   */
  listarFila(desde: Date, limite: number): VagaSalva[];
  /** Grava (upsert por URL) as candidaturas do Duet; `enviada` de vaga da fila vira `apliquei`. */
  registrarCandidaturas(candidaturas: readonly Candidatura[]): ResultadoRegistroCandidaturas;
  /** Chave/valor para estado de execução (offset do Telegram, última coleta etc.). */
  lerEstado(chave: string): string | null;
  gravarEstado(chave: string, valor: string): void;
  fechar(): void;
}
