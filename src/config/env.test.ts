import { describe, expect, it } from "vitest";
import { configEmail, configTelegram, validarEnv } from "./env.js";

function envValido(parcial: Record<string, string | undefined> = {}) {
  return {
    GITHUB_TOKEN: "ghp_exemplo123",
    TELEGRAM_BOT_TOKEN: "123456:ABC-DEF",
    TELEGRAM_CHAT_ID: "-1001234567890",
    TELEGRAM_USER_ID: "987654321",
    TELEGRAM_TOPICO_DEV: "2",
    TELEGRAM_TOPICO_SUPORTE: "3",
    ...parcial,
  };
}

describe("validarEnv", () => {
  it("valida variáveis obrigatórias e aplica defaults", () => {
    const env = validarEnv(envValido());
    expect(env).toEqual({
      GITHUB_TOKEN: "ghp_exemplo123",
      TELEGRAM_BOT_TOKEN: "123456:ABC-DEF",
      TELEGRAM_CHAT_ID: -1001234567890,
      TELEGRAM_USER_ID: 987654321,
      TELEGRAM_TOPICO_DEV: 2,
      TELEGRAM_TOPICO_SUPORTE: 3,
      DB_PATH: "./data/radar.db",
      TZ: "America/Recife",
      CRON_RESUMO: "0 8 * * *",
      CRON_COLETA: "0 */3 * * *",
      CRON_BACKUP: "30 3 * * *",
      BACKUP_DIR: "./data/backups",
      BACKUP_MANTER: 7,
      SMTP_HOST: "smtp.gmail.com",
      SMTP_PORTA: 465,
      HORA_RESUMO: 8,
      INTERVALO_COLETA_HORAS: 3,
      FILA_TAMANHO: 20,
      FILA_DIAS: 7,
    });
  });

  it("permite GITHUB_TOKEN ausente ou vazio (vira undefined)", () => {
    expect(validarEnv(envValido({ GITHUB_TOKEN: undefined })).GITHUB_TOKEN).toBeUndefined();
    expect(validarEnv(envValido({ GITHUB_TOKEN: "   " })).GITHUB_TOKEN).toBeUndefined();
  });

  it("permite sobrescrever defaults (DB_PATH, TZ, crons)", () => {
    const env = validarEnv(
      envValido({
        DB_PATH: "/var/lib/radar.db",
        TZ: "America/Sao_Paulo",
        CRON_RESUMO: "30 7 * * *",
        CRON_COLETA: "0 */6 * * *",
      }),
    );
    expect(env.DB_PATH).toBe("/var/lib/radar.db");
    expect(env.TZ).toBe("America/Sao_Paulo");
    expect(env.CRON_RESUMO).toBe("30 7 * * *");
    expect(env.CRON_COLETA).toBe("0 */6 * * *");
  });

  it("rejeita Telegram pela metade (sem o token)", () => {
    expect(() => validarEnv(envValido({ TELEGRAM_BOT_TOKEN: "" }))).toThrow(
      /TELEGRAM_BOT_TOKEN: falta preencher/,
    );
    expect(() => validarEnv(envValido({ TELEGRAM_BOT_TOKEN: undefined }))).toThrow(
      /TELEGRAM_BOT_TOKEN/,
    );
  });

  it("rejeita IDs do Telegram vazios ou não numéricos", () => {
    expect(() => validarEnv(envValido({ TELEGRAM_CHAT_ID: "" }))).toThrow(/TELEGRAM_CHAT_ID/);
    expect(() => validarEnv(envValido({ TELEGRAM_USER_ID: "abc" }))).toThrow(/TELEGRAM_USER_ID/);
    expect(() => validarEnv(envValido({ TELEGRAM_TOPICO_DEV: "2.5" }))).toThrow(
      /TELEGRAM_TOPICO_DEV/,
    );
  });

  it("valida BACKUP_MANTER como inteiro ≥ 1", () => {
    expect(validarEnv(envValido({ BACKUP_MANTER: "14" })).BACKUP_MANTER).toBe(14);
    expect(() => validarEnv(envValido({ BACKUP_MANTER: "0" }))).toThrow(/BACKUP_MANTER/);
  });

  it("fila do Duet: opcional, vazio vira undefined e FILA_REPO precisa ser dono/repo", () => {
    const vazio = validarEnv(envValido({ FILA_REPO: "", FILA_TOKEN: "" }));
    expect(vazio.FILA_REPO).toBeUndefined();
    expect(vazio.FILA_TOKEN).toBeUndefined();

    const env = validarEnv(
      envValido({ FILA_REPO: "rafael/radar-fila", FILA_TOKEN: "github_pat_x", FILA_TAMANHO: "30" }),
    );
    expect(env).toMatchObject({
      FILA_REPO: "rafael/radar-fila",
      FILA_TOKEN: "github_pat_x",
      FILA_TAMANHO: 30,
    });
    expect(() =>
      validarEnv(envValido({ FILA_REPO: "https://github.com/rafael/radar-fila" })),
    ).toThrow(/FILA_REPO/);
  });

  const SEM_TELEGRAM = {
    TELEGRAM_BOT_TOKEN: undefined,
    TELEGRAM_CHAT_ID: undefined,
    TELEGRAM_USER_ID: undefined,
    TELEGRAM_TOPICO_DEV: undefined,
    TELEGRAM_TOPICO_SUPORTE: undefined,
  };

  it("aceita só e-mail (sem Telegram) e usa o próprio usuário como destinatário", () => {
    const env = validarEnv(
      envValido({ ...SEM_TELEGRAM, SMTP_USUARIO: "rafael@gmail.com", SMTP_SENHA: "abcd efgh" }),
    );
    expect(configTelegram(env)).toBeNull();
    expect(configEmail(env)).toEqual({
      host: "smtp.gmail.com",
      porta: 465,
      usuario: "rafael@gmail.com",
      senha: "abcd efgh",
      para: "rafael@gmail.com",
    });
  });

  it("e-mail: EMAIL_PARA, host e porta podem ser trocados", () => {
    const env = validarEnv(
      envValido({
        SMTP_USUARIO: "radar@exemplo.com",
        SMTP_SENHA: "x",
        SMTP_HOST: "smtp.exemplo.com",
        SMTP_PORTA: "587",
        EMAIL_PARA: "rafael@gmail.com",
      }),
    );
    expect(configEmail(env)).toMatchObject({
      host: "smtp.exemplo.com",
      porta: 587,
      para: "rafael@gmail.com",
    });
    expect(configTelegram(env)).toMatchObject({
      chatId: -1001234567890,
      topicos: { dev: 2, suporte: 3 },
    });
  });

  it("rejeita e-mail pela metade e EMAIL_PARA inválido", () => {
    expect(() => validarEnv(envValido({ SMTP_USUARIO: "rafael@gmail.com" }))).toThrow(
      /SMTP_SENHA: falta preencher/,
    );
    expect(() =>
      validarEnv(envValido({ SMTP_USUARIO: "a@b.com", SMTP_SENHA: "x", EMAIL_PARA: "nada" })),
    ).toThrow(/EMAIL_PARA/);
  });

  it("exige ao menos um aviso (e-mail ou Telegram)", () => {
    expect(() => validarEnv(envValido(SEM_TELEGRAM))).toThrow(/ao menos um aviso/);
  });

  it("JANELA_COLETA_DIAS: opcional, inteiro de 1 a 30", () => {
    expect(validarEnv(envValido({ JANELA_COLETA_DIAS: "" })).JANELA_COLETA_DIAS).toBeUndefined();
    expect(validarEnv(envValido({ JANELA_COLETA_DIAS: "7" })).JANELA_COLETA_DIAS).toBe(7);
    expect(() => validarEnv(envValido({ JANELA_COLETA_DIAS: "0" }))).toThrow(/JANELA_COLETA_DIAS/);
    expect(() => validarEnv(envValido({ JANELA_COLETA_DIAS: "60" }))).toThrow(/JANELA_COLETA_DIAS/);
  });
});
