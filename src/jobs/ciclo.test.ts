import { Bot } from "grammy";
import type { Update } from "grammy/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { criarBot } from "../notificar/bot.js";
import { abrirBanco, criarRepositorio } from "../store/banco.js";
import type { RepositorioVagas } from "../store/tipos.js";
import {
  CHAVE_OFFSET_TELEGRAM,
  CHAVE_ULTIMA_COLETA,
  CHAVE_ULTIMO_RESUMO,
  dataHoraLocal,
  decidirTarefas,
  executarCiclo,
  processarAtualizacoes,
} from "./ciclo.js";
import type { Logger } from "./logger.js";

const CHAT_ID = -1001234567890;
const USER_ID = 987654321;
const CONFIG = { intervaloColetaHoras: 3, horaResumo: 8, timezone: "America/Recife" };

const loggerMudo: Logger = { info: () => {}, warn: () => {}, error: () => {} };

describe("dataHoraLocal", () => {
  it("converte para o fuso de Recife (UTC−3)", () => {
    expect(dataHoraLocal(new Date("2026-11-30T02:30:00Z"), "America/Recife")).toEqual({
      dia: "2026-11-29",
      hora: 23,
    });
    expect(dataHoraLocal(new Date("2026-11-30T11:00:00Z"), "America/Recife")).toEqual({
      dia: "2026-11-30",
      hora: 8,
    });
  });
});

describe("decidirTarefas", () => {
  const semEstado = { ultimaColeta: null, ultimoResumoDia: null };

  it("coleta na primeira execução e quando o intervalo venceu (com folga de 10 min)", () => {
    const agora = new Date("2026-11-30T15:00:00Z");
    expect(decidirTarefas(agora, semEstado, CONFIG).coletar).toBe(true);
    expect(
      decidirTarefas(agora, { ...semEstado, ultimaColeta: "2026-11-30T12:05:00Z" }, CONFIG).coletar,
    ).toBe(true);
    expect(
      decidirTarefas(agora, { ...semEstado, ultimaColeta: "2026-11-30T12:30:00Z" }, CONFIG).coletar,
    ).toBe(false);
  });

  it("resume uma vez por dia, a partir da hora configurada no fuso local", () => {
    // 07:59 em Recife
    expect(decidirTarefas(new Date("2026-11-30T10:59:00Z"), semEstado, CONFIG).resumir).toBe(false);
    // 08:20 em Recife (cron atrasado)
    const as820 = new Date("2026-11-30T11:20:00Z");
    expect(decidirTarefas(as820, semEstado, CONFIG).resumir).toBe(true);
    expect(
      decidirTarefas(as820, { ...semEstado, ultimoResumoDia: "2026-11-30" }, CONFIG).resumir,
    ).toBe(false);
    expect(
      decidirTarefas(as820, { ...semEstado, ultimoResumoDia: "2026-11-29" }, CONFIG).resumir,
    ).toBe(true);
  });

  it("permite forçar coleta e/ou resumo", () => {
    const agora = new Date("2026-11-30T10:00:00Z");
    const estado = { ultimaColeta: "2026-11-30T09:59:00Z", ultimoResumoDia: "2026-11-30" };
    expect(decidirTarefas(agora, estado, CONFIG, "coleta")).toMatchObject({
      coletar: true,
      resumir: false,
    });
    expect(decidirTarefas(agora, estado, CONFIG, "tudo")).toMatchObject({
      coletar: true,
      resumir: true,
    });
  });
});

function prepararBot(repo: RepositorioVagas, filas: Update[][]) {
  const chamadas: Array<{ method: string; payload: Record<string, unknown> }> = [];
  const bot = criarBot({ token: "000000:TEST", chatId: CHAT_ID, userId: USER_ID, repo });
  bot.botInfo = {
    id: 1,
    is_bot: true,
    first_name: "Radar",
    username: "radar_test_bot",
  } as Bot["botInfo"];

  bot.api.config.use(async (_prev, method, payload) => {
    chamadas.push({ method, payload: payload as Record<string, unknown> });
    if (method === "getUpdates") return { ok: true, result: filas.shift() ?? [] } as never;
    if (method === "answerCallbackQuery") {
      return {
        ok: false,
        error_code: 400,
        description: "Bad Request: query is too old and response timeout expired",
      } as never;
    }
    return { ok: true, result: true } as never;
  });
  return { bot, chamadas };
}

describe("processarAtualizacoes", () => {
  let repo: RepositorioVagas;
  beforeEach(() => {
    repo = criarRepositorio(abrirBanco(":memory:"));
  });
  afterEach(() => repo.fechar());

  it("registra clique atrasado (callback expirado) e avança o offset", async () => {
    repo.salvarVagas(
      [
        {
          vaga: {
            id: "v1",
            fonte: "github",
            origem: "backend-br/vagas",
            url: "https://ex.com/1",
            titulo: "Dev Node",
            tituloNormalizado: "dev node",
            empresa: "Acme",
            empresaNormalizada: "acme",
            descricao: "",
            descricaoNormalizada: "",
            labels: [],
            local: null,
            nivel: "junior",
            modalidade: "remoto",
            contrato: "clt",
            publicadaEm: "2026-11-30T06:00:00Z",
          },
          perfil: "dev",
          score: 70,
          motivos: ["remoto (+15)"],
        },
      ],
      new Date("2026-11-30T07:00:00Z"),
    );

    const clique: Update = {
      update_id: 500,
      callback_query: {
        id: "cb",
        from: { id: USER_ID, is_bot: false, first_name: "R" },
        chat_instance: "x",
        data: "a:v1",
        message: {
          message_id: 9,
          date: 1,
          chat: { id: CHAT_ID, type: "supergroup", title: "Radar" },
          text: "Vaga",
        },
      },
    };
    const { bot, chamadas } = prepararBot(repo, [[clique], []]);

    const resultado = await processarAtualizacoes(bot, repo, loggerMudo);

    expect(resultado).toEqual({ processadas: 1, falhas: 0 });
    expect(repo.lerEstado(CHAVE_OFFSET_TELEGRAM)).toBe("501");
    expect(chamadas.map((c) => c.method)).toEqual([
      "getUpdates",
      "answerCallbackQuery",
      "editMessageText",
      "getUpdates",
    ]);
    expect(chamadas[3]?.payload.offset).toBe(501);
    expect(repo.resumoSemana(new Date("2026-11-29T00:00:00Z"))[0]?.aplicadas).toBe(1);
  });
});

describe("executarCiclo", () => {
  let repo: RepositorioVagas;
  beforeEach(() => {
    repo = criarRepositorio(abrirBanco(":memory:"));
  });
  afterEach(() => repo.fechar());

  it("uma etapa falhando não impede as outras e não marca a que falhou como feita", async () => {
    const { bot } = prepararBot(repo, [[]]);
    const agora = new Date("2026-11-30T11:15:00Z"); // 08:15 em Recife
    const resumir = vi.fn(async () => {});

    const resultado = await executarCiclo({
      bot,
      repo,
      config: CONFIG,
      agora,
      logger: loggerMudo,
      coletar: async () => {
        throw new Error("normalizar não implementado");
      },
      resumir,
    });

    expect(resultado).toMatchObject({ coletou: false, resumiu: true, erros: ["coleta"] });
    expect(resumir).toHaveBeenCalledTimes(1);
    expect(repo.lerEstado(CHAVE_ULTIMA_COLETA)).toBeNull();
    expect(repo.lerEstado(CHAVE_ULTIMO_RESUMO)).toBe("2026-11-30");
  });

  it("sincroniza a fila do Duet em todo ciclo, depois da coleta, e isola a falha", async () => {
    const { bot } = prepararBot(repo, [[]]);
    const ordem: string[] = [];
    const base = {
      bot,
      repo,
      config: CONFIG,
      agora: new Date("2026-11-30T10:00:00Z"), // 07:00 em Recife, sem resumo
      logger: loggerMudo,
      coletar: async () => {
        ordem.push("coleta");
      },
      resumir: async () => {},
    };

    const ok = await executarCiclo({
      ...base,
      sincronizarFila: async () => {
        ordem.push("fila");
      },
    });
    expect(ok).toMatchObject({ coletou: true, sincronizouFila: true, erros: [] });
    expect(ordem).toEqual(["coleta", "fila"]);

    const { bot: bot2 } = prepararBot(repo, [[]]);
    const falha = await executarCiclo({
      ...base,
      bot: bot2,
      sincronizarFila: async () => {
        throw new Error("HTTP 401");
      },
    });
    expect(falha).toMatchObject({ sincronizouFila: false, erros: ["fila"] });

    const { bot: bot3 } = prepararBot(repo, [[]]);
    const semFila = await executarCiclo({ ...base, bot: bot3 });
    expect(semFila.sincronizouFila).toBe(false);
  });

  it("sem bot (só e-mail): pula o Telegram e roda coleta e resumo", async () => {
    const resumir = vi.fn(async () => {});
    const resultado = await executarCiclo({
      repo,
      config: CONFIG,
      agora: new Date("2026-11-30T11:15:00Z"), // 08:15 em Recife
      logger: loggerMudo,
      coletar: async () => {},
      resumir,
    });

    expect(resultado).toMatchObject({
      atualizacoes: null,
      coletou: true,
      resumiu: true,
      erros: [],
    });
    expect(resumir).toHaveBeenCalledTimes(1);
  });
});
