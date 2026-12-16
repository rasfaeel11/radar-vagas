/**
 * Entrypoint do modo ciclo (GitHub Actions): uma execução curta que processa
 * cliques/comandos pendentes do Telegram (se configurado), coleta se já deu a
 * hora e envia o resumo diário (e-mail e/ou Telegram) se ainda não saiu hoje.
 * Veja `src/jobs/ciclo.ts`.
 *
 * Não rode junto com `npm start`: os dois disputam as atualizações do bot.
 */
import { appendFileSync } from "node:fs";
import { carregarEmpresas, carregarPerfis, carregarRepos } from "./config/arquivos.js";
import { carregarArquivoEnv, configEmail, configTelegram, validarEnv } from "./config/env.js";
import { criarClienteRepoFila } from "./fila/repositorio.js";
import { sincronizarFila } from "./fila/sincronizar.js";
import { criarFontesPadrao } from "./fontes/coletar.js";
import { CHAVE_ULTIMO_RESUMO, executarCiclo, type Forcar } from "./jobs/ciclo.js";
import { calcularDespertar } from "./jobs/despertar.js";
import { executarColeta } from "./jobs/coleta.js";
import { criarLoggerConsole } from "./jobs/logger.js";
import { executarResumo } from "./jobs/resumo.js";
import { criarBot } from "./notificar/bot.js";
import { criarEnviadorSmtp } from "./notificar/email.js";
import { abrirBanco, criarRepositorio } from "./store/banco.js";

const VALORES_FORCAR: readonly Forcar[] = ["coleta", "resumo", "tudo", "nada"];

async function main(): Promise<number> {
  const logger = criarLoggerConsole();
  carregarArquivoEnv();
  const env = validarEnv();

  const forcarBruto = process.env.FORCAR?.trim() || "nada";
  const forcar = (VALORES_FORCAR as readonly string[]).includes(forcarBruto)
    ? (forcarBruto as Forcar)
    : "nada";

  const perfis = carregarPerfis();
  const empresas = carregarEmpresas();
  const repos = carregarRepos();

  const repo = criarRepositorio(abrirBanco(env.DB_PATH));
  try {
    const fontes = criarFontesPadrao({
      repos: repos.github,
      empresas,
      tokenGithub: env.GITHUB_TOKEN,
      logger,
    });
    const telegram = configTelegram(env);
    const email = configEmail(env);
    const bot = telegram
      ? criarBot({ token: telegram.token, chatId: telegram.chatId, userId: telegram.userId, repo })
      : undefined;
    logger.info(
      `[ciclo] avisos: ${[email && "e-mail", telegram && "telegram"].filter(Boolean).join(" + ")}`,
    );

    const { FILA_REPO: filaRepo, FILA_TOKEN: filaToken } = env;
    if (!filaRepo || !filaToken) {
      logger.info("[ciclo] fila do Duet desativada (FILA_REPO/FILA_TOKEN vazios)");
    }

    const resultado = await executarCiclo({
      bot,
      repo,
      logger,
      forcar,
      config: {
        intervaloColetaHoras: env.INTERVALO_COLETA_HORAS,
        horaResumo: env.HORA_RESUMO,
        timezone: env.TZ,
      },
      coletar: async () => {
        await executarColeta({
          fontes,
          perfis,
          repo,
          logger,
          janelaColetaHoras: env.JANELA_COLETA_DIAS ? env.JANELA_COLETA_DIAS * 24 : undefined,
        });
      },
      resumir: () =>
        executarResumo({
          repo,
          logger,
          telegram:
            bot && telegram
              ? { bot, chatId: telegram.chatId, topicos: telegram.topicos }
              : undefined,
          email: email
            ? {
                enviador: criarEnviadorSmtp(email),
                para: email.para,
                perfis: Object.keys(perfis),
                timezone: env.TZ,
              }
            : undefined,
        }),
      sincronizarFila:
        filaRepo && filaToken
          ? () =>
              sincronizarFila({
                cliente: criarClienteRepoFila({ repo: filaRepo, token: filaToken }),
                repo,
                dias: env.FILA_DIAS,
                tamanho: env.FILA_TAMANHO,
                logger,
              })
          : undefined,
    });

    // Diz ao workflow quando disparar o próximo resumo (despertador.yml), porque o
    // agendador do GitHub pula as rodadas da manhã. Fora do Actions não faz nada.
    const saida = process.env.GITHUB_OUTPUT;
    if (saida) {
      const alvo = calcularDespertar(new Date(), repo.lerEstado(CHAVE_ULTIMO_RESUMO), {
        horaResumo: env.HORA_RESUMO,
        timezone: env.TZ,
      });
      appendFileSync(saida, `despertar_em=${alvo.toISOString()}\n`);
      logger.info(`[ciclo] próximo resumo agendado para ${alvo.toISOString()}`);
    }

    return resultado.erros.length > 0 ? 1 : 0;
  } finally {
    repo.fechar();
  }
}

main()
  .then((codigo) => {
    process.exitCode = codigo;
  })
  .catch((erro: unknown) => {
    criarLoggerConsole().error("[ciclo] falha fatal", erro);
    process.exitCode = 1;
  });
