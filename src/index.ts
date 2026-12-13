import { carregarEmpresas, carregarPerfis, carregarRepos } from "./config/arquivos.js";
import { carregarArquivoEnv, configTelegram, validarEnv } from "./config/env.js";
import { criarFontesPadrao } from "./fontes/coletar.js";
import { iniciarAgendador } from "./jobs/agendador.js";
import { executarColeta } from "./jobs/coleta.js";
import { criarLoggerConsole } from "./jobs/logger.js";
import { executarResumo } from "./jobs/resumo.js";
import { criarBot } from "./notificar/bot.js";
import { fazerBackup } from "./store/backup.js";
import { abrirBanco, criarRepositorio } from "./store/banco.js";

async function iniciar(): Promise<void> {
  const logger = criarLoggerConsole();

  carregarArquivoEnv();
  const env = validarEnv();
  const telegram = configTelegram(env);
  if (!telegram) {
    throw new Error(
      "o modo servidor (npm start) precisa do Telegram (TELEGRAM_* no .env). Para receber por e-mail, use o modo GitHub Actions (docs/deploy.md).",
    );
  }

  const perfis = carregarPerfis();
  const empresas = carregarEmpresas();
  const repos = carregarRepos();

  const db = abrirBanco(env.DB_PATH);
  const repo = criarRepositorio(db);

  const fontes = criarFontesPadrao({
    repos: repos.github,
    empresas,
    tokenGithub: env.GITHUB_TOKEN,
    logger,
  });

  const bot = criarBot({
    token: telegram.token,
    chatId: telegram.chatId,
    userId: telegram.userId,
    repo,
  });

  const agendador = iniciarAgendador({
    cronColeta: env.CRON_COLETA,
    cronResumo: env.CRON_RESUMO,
    cronBackup: env.CRON_BACKUP,
    timezone: env.TZ,
    logger,
    aoColetar: () =>
      executarColeta({
        fontes,
        perfis,
        repo,
        logger,
      }),
    aoEnviarResumo: () =>
      executarResumo({
        repo,
        logger,
        telegram: { bot, chatId: telegram.chatId, topicos: telegram.topicos },
      }),
    aoFazerBackup: async () => {
      const { arquivo, removidos } = await fazerBackup(db, {
        diretorio: env.BACKUP_DIR,
        agora: new Date(),
        manter: env.BACKUP_MANTER,
      });
      logger.info(`[backup] salvo em ${arquivo} (${removidos.length} antigo(s) removido(s))`);
    },
  });

  let encerrando = false;
  const encerrar = async (sinal: string): Promise<void> => {
    if (encerrando) return;
    encerrando = true;
    logger.info(`[app] encerrando (${sinal})...`);
    await agendador.parar();
    await bot.stop();
    repo.fechar();
    logger.info("[app] encerrado com sucesso");
  };

  process.once("SIGINT", () => void encerrar("SIGINT"));
  process.once("SIGTERM", () => void encerrar("SIGTERM"));

  logger.info(`[app] iniciando bot do Telegram (${fontes.length} fontes configuradas)`);
  await bot.start({
    onStart: (info) => {
      logger.info(`[app] bot @${info.username} conectado e pronto`);
    },
  });
}

iniciar().catch((erro: unknown) => {
  const logger = criarLoggerConsole();
  logger.error("[app] falha fatal na inicialização", erro);
  process.exit(1);
});
