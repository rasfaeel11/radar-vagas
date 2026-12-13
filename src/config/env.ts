import { z } from "zod";

const inteiroEnv = z
  .string()
  .trim()
  .regex(/^-?\d+$/, "deve ser um número inteiro")
  .transform((v) => Number(v));

const textoOpcional = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

const inteiroOpcional = textoOpcional.pipe(
  z
    .string()
    .regex(/^-?\d+$/, "deve ser um número inteiro")
    .transform((v) => Number(v))
    .optional(),
);

const CAMPOS_TELEGRAM = [
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "TELEGRAM_USER_ID",
  "TELEGRAM_TOPICO_DEV",
  "TELEGRAM_TOPICO_SUPORTE",
] as const;

const CAMPOS_EMAIL = ["SMTP_USUARIO", "SMTP_SENHA"] as const;

export const envSchema = z
  .object({
    GITHUB_TOKEN: textoOpcional,
    // Telegram (opcional): preencha os cinco ou nenhum
    TELEGRAM_BOT_TOKEN: textoOpcional,
    TELEGRAM_CHAT_ID: inteiroOpcional,
    TELEGRAM_USER_ID: inteiroOpcional,
    TELEGRAM_TOPICO_DEV: inteiroOpcional,
    TELEGRAM_TOPICO_SUPORTE: inteiroOpcional,
    // Resumo por e-mail (opcional): SMTP_USUARIO e SMTP_SENHA juntos ativam
    SMTP_HOST: textoOpcional.pipe(z.string().default("smtp.gmail.com")),
    SMTP_PORTA: inteiroOpcional.pipe(z.number().int().min(1).max(65535).default(465)),
    SMTP_USUARIO: textoOpcional,
    SMTP_SENHA: textoOpcional,
    EMAIL_PARA: textoOpcional.pipe(z.email("deve ser um e-mail válido").optional()),
    DB_PATH: z.string().trim().min(1).default("./data/radar.db"),
    TZ: z.string().trim().min(1).default("America/Recife"),
    CRON_RESUMO: z.string().trim().min(1).default("0 8 * * *"),
    CRON_COLETA: z.string().trim().min(1).default("0 */3 * * *"),
    CRON_BACKUP: z.string().trim().min(1).default("30 3 * * *"),
    BACKUP_DIR: z.string().trim().min(1).default("./data/backups"),
    BACKUP_MANTER: inteiroEnv.pipe(z.number().int().min(1, "deve ser ≥ 1")).default(7),
    // Modo ciclo (GitHub Actions)
    HORA_RESUMO: inteiroEnv.pipe(z.number().int().min(0).max(23)).default(8),
    INTERVALO_COLETA_HORAS: inteiroEnv.pipe(z.number().int().min(1).max(24)).default(3),
    // Busca extra (execução manual): quantos dias para trás a coleta olha. Vazio = 3 dias.
    JANELA_COLETA_DIAS: inteiroOpcional.pipe(z.number().int().min(1).max(30).optional()),
    // Fila do Claude Duet (repo privado). Sem FILA_REPO e FILA_TOKEN a etapa é pulada.
    FILA_REPO: textoOpcional.pipe(
      z
        .string()
        .regex(/^[\w.-]+\/[\w.-]+$/, 'use "dono/repositorio"')
        .optional(),
    ),
    FILA_TOKEN: textoOpcional,
    FILA_TAMANHO: inteiroEnv.pipe(z.number().int().min(1).max(100)).default(20),
    FILA_DIAS: inteiroEnv.pipe(z.number().int().min(1).max(30)).default(7),
  })
  .superRefine((env, ctx) => {
    /** Um grupo de campos vale inteiro ou vazio; pela metade é erro em cada campo faltante. */
    const situacao = (campos: readonly (keyof typeof env)[], grupo: string) => {
      const faltando = campos.filter((c) => env[c] === undefined);
      if (faltando.length === 0) return "completo";
      if (faltando.length === campos.length) return "vazio";
      for (const campo of faltando) {
        ctx.addIssue({
          code: "custom",
          path: [campo],
          message: `falta preencher (${grupo} configurado pela metade)`,
        });
      }
      return "incompleto";
    };

    const telegram = situacao(CAMPOS_TELEGRAM, "Telegram");
    const email = situacao(CAMPOS_EMAIL, "e-mail");
    if (telegram === "vazio" && email === "vazio") {
      ctx.addIssue({
        code: "custom",
        path: [],
        message:
          "configure ao menos um aviso: e-mail (SMTP_USUARIO e SMTP_SENHA) ou Telegram (TELEGRAM_*)",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export interface ConfigTelegram {
  token: string;
  chatId: number;
  userId: number;
  topicos: Record<string, number>;
}

export interface ConfigEmail {
  host: string;
  porta: number;
  usuario: string;
  senha: string;
  /** Destinatário do resumo; por padrão o próprio SMTP_USUARIO. */
  para: string;
}

/** Configuração do Telegram, ou `null` se não foi preenchida. */
export function configTelegram(env: Env): ConfigTelegram | null {
  const {
    TELEGRAM_BOT_TOKEN: token,
    TELEGRAM_CHAT_ID: chatId,
    TELEGRAM_USER_ID: userId,
    TELEGRAM_TOPICO_DEV: dev,
    TELEGRAM_TOPICO_SUPORTE: suporte,
  } = env;
  if (
    token === undefined ||
    chatId === undefined ||
    userId === undefined ||
    dev === undefined ||
    suporte === undefined
  ) {
    return null;
  }
  return { token, chatId, userId, topicos: { dev, suporte } };
}

/** Configuração do resumo por e-mail, ou `null` se não foi preenchida. */
export function configEmail(env: Env): ConfigEmail | null {
  const { SMTP_USUARIO: usuario, SMTP_SENHA: senha } = env;
  if (usuario === undefined || senha === undefined) return null;
  return {
    host: env.SMTP_HOST,
    porta: env.SMTP_PORTA,
    usuario,
    senha,
    para: env.EMAIL_PARA ?? usuario,
  };
}

/**
 * Carrega o arquivo `.env` (se existir) para `process.env` usando a API nativa do Node 22+.
 * Ignora se o arquivo não existir; relança qualquer outro erro de leitura.
 */
export function carregarArquivoEnv(caminho = ".env"): void {
  try {
    process.loadEnvFile(caminho);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
}

/**
 * Valida as variáveis de ambiente (por padrão `process.env`).
 * Lança erro descritivo listando todos os campos inválidos ou faltantes.
 */
export function validarEnv(origem: Record<string, string | undefined> = process.env): Env {
  const resultado = envSchema.safeParse(origem);
  if (!resultado.success) {
    const detalhes = resultado.error.issues
      .map((i) => `${i.path.join(".") || "(raiz)"}: ${i.message}`)
      .join("; ");
    throw new Error(`Configuração de ambiente (.env) inválida: ${detalhes}`);
  }
  return resultado.data;
}
