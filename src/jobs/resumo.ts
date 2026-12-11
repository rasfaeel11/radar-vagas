import type { Bot } from "grammy";
import { enviarResumoDiario } from "../notificar/bot.js";
import { enviarResumoEmail, type EnviadorEmail } from "../notificar/email.js";
import type { RepositorioVagas } from "../store/tipos.js";
import { criarLoggerConsole, type Logger } from "./logger.js";

export interface ResumoViaTelegram {
  bot: Bot;
  chatId: number;
  /** Mapa de nome do perfil (ex.: "dev", "suporte") para `message_thread_id`. */
  topicos: Readonly<Record<string, number>>;
}

export interface ResumoViaEmail {
  enviador: EnviadorEmail;
  para: string;
  perfis: readonly string[];
  timezone?: string;
}

export interface OpcoesExecucaoResumo {
  repo: RepositorioVagas;
  /** Pelo menos um dos dois avisos precisa estar presente. */
  telegram?: ResumoViaTelegram;
  email?: ResumoViaEmail;
  agora?: Date;
  limitePorTopico?: number;
  logger?: Logger;
}

export interface ResultadoExecucaoResumo {
  enviadosPorPerfil: Record<string, number>;
  totalEnviados: number;
  /** Se saiu o e-mail do resumo (`null` quando o e-mail não está configurado). */
  emailEnviado: boolean | null;
  duracaoMs: number;
}

/**
 * Executa o resumo diário (até 15 vagas por perfil): primeiro o e-mail, depois o
 * Telegram. Quem roda por último registra os envios, para as duas saídas
 * mostrarem as mesmas vagas e nenhuma se repetir no dia seguinte.
 */
export async function executarResumo(
  opcoes: OpcoesExecucaoResumo,
): Promise<ResultadoExecucaoResumo> {
  const inicioMs = Date.now();
  const agora = opcoes.agora ?? new Date();
  const logger = opcoes.logger ?? criarLoggerConsole();
  const { telegram, email } = opcoes;

  if (!telegram && !email) {
    throw new Error("resumo sem destino: configure e-mail ou Telegram");
  }

  logger.info(`[resumo] iniciando envio diário (${agora.toISOString()})`);

  let enviadosPorPerfil: Record<string, number> = {};
  let totalEnviados = 0;
  let emailEnviado: boolean | null = null;

  if (email) {
    const resultado = await enviarResumoEmail({
      enviador: email.enviador,
      para: email.para,
      repo: opcoes.repo,
      perfis: email.perfis,
      agora,
      timezone: email.timezone,
      limitePorPerfil: opcoes.limitePorTopico,
      registrarEnvios: !telegram,
    });
    emailEnviado = resultado.enviou;
    ({ enviadosPorPerfil, totalEnviados } = resultado);
    logger.info(
      resultado.enviou
        ? `[resumo] e-mail enviado com ${resultado.totalEnviados} vaga(s)`
        : "[resumo] nenhuma vaga nova: e-mail não enviado",
    );
  }

  if (telegram) {
    ({ enviadosPorPerfil, totalEnviados } = await enviarResumoDiario({
      bot: telegram.bot,
      repo: opcoes.repo,
      chatId: telegram.chatId,
      topicos: telegram.topicos,
      agora,
      limitePorTopico: opcoes.limitePorTopico,
    }));
  }

  const duracaoMs = Math.max(0, Date.now() - inicioMs);
  const detalhesPerfis = Object.entries(enviadosPorPerfil)
    .map(([perfil, qtd]) => `${perfil}=${qtd}`)
    .join(", ");

  logger.info(
    `[resumo] concluído em ${duracaoMs}ms — total=${totalEnviados}${detalhesPerfis ? ` (${detalhesPerfis})` : ""}`,
  );

  return { enviadosPorPerfil, totalEnviados, emailEnviado, duracaoMs };
}
