import cron, { type ScheduledTask } from "node-cron";
import { criarLoggerConsole, type Logger } from "./logger.js";

export const TIMEZONE_PADRAO = "America/Recife";
export const CRON_COLETA_PADRAO = "0 */3 * * *";
export const CRON_RESUMO_PADRAO = "0 8 * * *";
export const CRON_BACKUP_PADRAO = "30 3 * * *";

export interface OpcoesAgendador {
  cronColeta?: string;
  cronResumo?: string;
  timezone?: string;
  aoColetar: () => Promise<unknown>;
  aoEnviarResumo: () => Promise<unknown>;
  /** Backup do banco (opcional). Só é agendado se informado. */
  aoFazerBackup?: () => Promise<unknown>;
  cronBackup?: string;
  logger?: Logger;
}

export interface Agendador {
  tarefas: {
    coleta: ScheduledTask;
    resumo: ScheduledTask;
    backup?: ScheduledTask;
  };
  executarColetaAgora(): Promise<void>;
  executarResumoAgora(): Promise<void>;
  executarBackupAgora(): Promise<void>;
  parar(): Promise<void>;
}

/**
 * Agenda os jobs periódicos de coleta e resumo diário via `node-cron`,
 * no fuso configurado (padrão `America/Recife`), com prevenção de sobreposição
 * e captura de erros para não derrubar o processo.
 */
export function iniciarAgendador(opcoes: OpcoesAgendador): Agendador {
  const cronColeta = opcoes.cronColeta ?? CRON_COLETA_PADRAO;
  const cronResumo = opcoes.cronResumo ?? CRON_RESUMO_PADRAO;
  const cronBackup = opcoes.cronBackup ?? CRON_BACKUP_PADRAO;
  const timezone = opcoes.timezone ?? TIMEZONE_PADRAO;
  const logger = opcoes.logger ?? criarLoggerConsole();

  if (!cron.validate(cronColeta)) {
    throw new Error(`Expressão cron inválida para coleta: "${cronColeta}"`);
  }
  if (!cron.validate(cronResumo)) {
    throw new Error(`Expressão cron inválida para resumo: "${cronResumo}"`);
  }
  if (opcoes.aoFazerBackup && !cron.validate(cronBackup)) {
    throw new Error(`Expressão cron inválida para backup: "${cronBackup}"`);
  }

  const executarSeguro = async (nome: string, fn: () => Promise<unknown>): Promise<void> => {
    try {
      await fn();
    } catch (erro) {
      logger.error(`[${nome}] erro na execução`, erro);
    }
  };

  const executarColetaAgora = () => executarSeguro("coleta", opcoes.aoColetar);
  const executarResumoAgora = () => executarSeguro("resumo", opcoes.aoEnviarResumo);
  const aoFazerBackup = opcoes.aoFazerBackup;
  const executarBackupAgora = aoFazerBackup
    ? () => executarSeguro("backup", aoFazerBackup)
    : async () => {};

  const coleta = cron.schedule(cronColeta, executarColetaAgora, {
    timezone,
    name: "coleta",
    noOverlap: true,
  });

  const resumo = cron.schedule(cronResumo, executarResumoAgora, {
    timezone,
    name: "resumo",
    noOverlap: true,
  });

  const backup = aoFazerBackup
    ? cron.schedule(cronBackup, executarBackupAgora, {
        timezone,
        name: "backup",
        noOverlap: true,
      })
    : undefined;

  const descricaoBackup = backup ? `, backup="${cronBackup}"` : "";
  logger.info(
    `[agendador] jobs iniciados (tz=${timezone}) — coleta="${cronColeta}", resumo="${cronResumo}"${descricaoBackup}`,
  );

  const tarefas = backup ? { coleta, resumo, backup } : { coleta, resumo };

  return {
    tarefas,
    executarColetaAgora,
    executarResumoAgora,
    executarBackupAgora,
    async parar() {
      for (const tarefa of Object.values(tarefas)) {
        await tarefa.stop();
        await tarefa.destroy();
      }
      logger.info("[agendador] jobs encerrados");
    },
  };
}
