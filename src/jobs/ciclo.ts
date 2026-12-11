import type { Bot } from "grammy";
import type { RepositorioVagas } from "../store/tipos.js";
import { criarLoggerConsole, type Logger } from "./logger.js";

/**
 * Modo "ciclo": em vez de um processo 24h (long polling + node-cron), uma execução
 * curta e periódica (ex.: GitHub Actions a cada 15 min) que:
 * 1. processa os cliques e comandos pendentes no Telegram (se configurado);
 * 2. coleta, se já passou o intervalo desde a última coleta;
 * 3. envia o resumo, se já passou da hora do resumo e ele ainda não saiu hoje;
 * 4. sincroniza a fila do Claude Duet (se configurada): importa as candidaturas
 *    e publica as melhores vagas pendentes. Roda em todo ciclo.
 *
 * As decisões usam o estado gravado no banco, então atrasos ou execuções
 * puladas do agendador não fazem perder coleta nem resumo.
 */

export const CHAVE_OFFSET_TELEGRAM = "telegram_offset";
export const CHAVE_ULTIMA_COLETA = "ultima_coleta";
export const CHAVE_ULTIMO_RESUMO = "ultimo_resumo_dia";

/** Folga para o agendador não pular uma coleta por alguns minutos de diferença. */
const FOLGA_COLETA_MS = 10 * 60 * 1000;

export interface ConfigCiclo {
  intervaloColetaHoras: number;
  horaResumo: number;
  timezone: string;
}

export type Forcar = "coleta" | "resumo" | "tudo" | "nada";

export interface DecisaoCiclo {
  coletar: boolean;
  resumir: boolean;
  /** Data local (AAAA-MM-DD) no fuso configurado. */
  diaLocal: string;
}

/** Data (AAAA-MM-DD) e hora (0–23) locais de `agora` no fuso informado. */
export function dataHoraLocal(agora: Date, timezone: string): { dia: string; hora: number } {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(agora);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return {
    dia: `${valor("year")}-${valor("month")}-${valor("day")}`,
    hora: Number(valor("hour")),
  };
}

export function decidirTarefas(
  agora: Date,
  estado: { ultimaColeta: string | null; ultimoResumoDia: string | null },
  config: ConfigCiclo,
  forcar: Forcar = "nada",
): DecisaoCiclo {
  const { dia, hora } = dataHoraLocal(agora, config.timezone);

  const intervaloMs = config.intervaloColetaHoras * 60 * 60 * 1000;
  const ultimaColetaMs = estado.ultimaColeta ? Date.parse(estado.ultimaColeta) : Number.NaN;
  const coletaVencida =
    Number.isNaN(ultimaColetaMs) ||
    agora.getTime() - ultimaColetaMs >= intervaloMs - FOLGA_COLETA_MS;

  const resumoVencido = hora >= config.horaResumo && estado.ultimoResumoDia !== dia;

  return {
    coletar: coletaVencida || forcar === "coleta" || forcar === "tudo",
    resumir: resumoVencido || forcar === "resumo" || forcar === "tudo",
    diaLocal: dia,
  };
}

export interface ResultadoAtualizacoes {
  processadas: number;
  falhas: number;
}

/**
 * Busca as atualizações pendentes (getUpdates sem long polling), entrega cada uma
 * aos handlers do bot e confirma o offset no Telegram e no banco.
 */
export async function processarAtualizacoes(
  bot: Bot,
  repo: RepositorioVagas,
  logger: Logger,
): Promise<ResultadoAtualizacoes> {
  if (!bot.isInited()) await bot.init();

  let offset = Number(repo.lerEstado(CHAVE_OFFSET_TELEGRAM) ?? "0") || 0;
  let processadas = 0;
  let falhas = 0;

  for (;;) {
    const updates = await bot.api.getUpdates({
      offset: offset || undefined,
      timeout: 0,
      limit: 100,
      allowed_updates: ["message", "callback_query"],
    });
    if (updates.length === 0) break;

    for (const update of updates) {
      try {
        await bot.handleUpdate(update);
        processadas += 1;
      } catch (erro) {
        falhas += 1;
        logger.error(`[telegram] falha no update ${update.update_id}`, erro);
      }
      offset = update.update_id + 1;
      repo.gravarEstado(CHAVE_OFFSET_TELEGRAM, String(offset));
    }
  }

  return { processadas, falhas };
}

export interface OpcoesCiclo {
  /** Bot do Telegram; omitido quando o aviso é só por e-mail. */
  bot?: Bot;
  repo: RepositorioVagas;
  config: ConfigCiclo;
  coletar: () => Promise<unknown>;
  resumir: () => Promise<unknown>;
  /** Fila do Duet; omitida quando FILA_REPO/FILA_TOKEN não estão configurados. */
  sincronizarFila?: () => Promise<unknown>;
  agora?: Date;
  forcar?: Forcar;
  logger?: Logger;
}

export interface ResultadoCiclo {
  atualizacoes: ResultadoAtualizacoes | null;
  coletou: boolean;
  resumiu: boolean;
  sincronizouFila: boolean;
  /** Etapas que falharam (as outras continuam rodando). */
  erros: string[];
}

export async function executarCiclo(opcoes: OpcoesCiclo): Promise<ResultadoCiclo> {
  const agora = opcoes.agora ?? new Date();
  const logger = opcoes.logger ?? criarLoggerConsole();
  const { repo } = opcoes;
  const erros: string[] = [];

  let atualizacoes: ResultadoAtualizacoes | null = null;
  if (opcoes.bot) {
    try {
      atualizacoes = await processarAtualizacoes(opcoes.bot, repo, logger);
      logger.info(
        `[ciclo] telegram: ${atualizacoes.processadas} atualização(ões), ${atualizacoes.falhas} falha(s)`,
      );
    } catch (erro) {
      erros.push("telegram");
      logger.error("[ciclo] falha ao buscar atualizações do Telegram", erro);
    }
  }

  const decisao = decidirTarefas(
    agora,
    {
      ultimaColeta: repo.lerEstado(CHAVE_ULTIMA_COLETA),
      ultimoResumoDia: repo.lerEstado(CHAVE_ULTIMO_RESUMO),
    },
    opcoes.config,
    opcoes.forcar,
  );
  logger.info(
    `[ciclo] dia=${decisao.diaLocal} coletar=${decisao.coletar} resumir=${decisao.resumir}`,
  );

  let coletou = false;
  if (decisao.coletar) {
    try {
      await opcoes.coletar();
      repo.gravarEstado(CHAVE_ULTIMA_COLETA, agora.toISOString());
      coletou = true;
    } catch (erro) {
      erros.push("coleta");
      logger.error("[ciclo] falha na coleta", erro);
    }
  }

  let resumiu = false;
  if (decisao.resumir) {
    try {
      await opcoes.resumir();
      repo.gravarEstado(CHAVE_ULTIMO_RESUMO, decisao.diaLocal);
      resumiu = true;
    } catch (erro) {
      erros.push("resumo");
      logger.error("[ciclo] falha no resumo", erro);
    }
  }

  let sincronizouFila = false;
  if (opcoes.sincronizarFila) {
    try {
      await opcoes.sincronizarFila();
      sincronizouFila = true;
    } catch (erro) {
      erros.push("fila");
      logger.error("[ciclo] falha ao sincronizar a fila do Duet", erro);
    }
  }

  return { atualizacoes, coletou, resumiu, sincronizouFila, erros };
}
