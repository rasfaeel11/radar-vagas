import { describe, expect, it } from "vitest";
import { calcularDespertar, instanteLocal } from "./despertar.js";

const CONFIG = { horaResumo: 8, timezone: "America/Recife" };

describe("instanteLocal", () => {
  it("converte horário de Recife (UTC−3) para UTC", () => {
    expect(instanteLocal("2026-12-17", 8, 5, "America/Recife").toISOString()).toBe(
      "2026-12-17T11:05:00.000Z",
    );
  });

  it("respeita horário de verão em outros fusos", () => {
    expect(instanteLocal("2026-07-01", 8, 5, "America/New_York").toISOString()).toBe(
      "2026-07-01T12:05:00.000Z",
    );
    expect(instanteLocal("2026-12-01", 8, 5, "America/New_York").toISOString()).toBe(
      "2026-12-01T13:05:00.000Z",
    );
  });
});

describe("calcularDespertar", () => {
  it("de madrugada, mira o resumo de hoje às 8:05", () => {
    const alvo = calcularDespertar(new Date("2026-12-16T07:30:00Z"), "2026-12-15", CONFIG);
    expect(alvo.toISOString()).toBe("2026-12-16T11:05:00.000Z");
  });

  it("depois que o resumo de hoje saiu, mira amanhã às 8:05", () => {
    const alvo = calcularDespertar(new Date("2026-12-16T14:44:00Z"), "2026-12-16", CONFIG);
    expect(alvo.toISOString()).toBe("2026-12-17T11:05:00.000Z");
  });

  it("à noite, mira o dia seguinte (virada de mês incluída)", () => {
    const alvo = calcularDespertar(new Date("2026-12-31T23:00:00Z"), "2026-12-31", CONFIG);
    expect(alvo.toISOString()).toBe("2027-01-01T11:05:00.000Z");
  });

  it("se já passou da hora e o resumo não saiu, deixa para amanhã (o próprio ciclo tenta agora)", () => {
    const alvo = calcularDespertar(new Date("2026-12-16T13:00:00Z"), "2026-12-15", CONFIG);
    expect(alvo.toISOString()).toBe("2026-12-17T11:05:00.000Z");
  });

  it("sem resumo nenhum ainda, antes da hora mira hoje", () => {
    const alvo = calcularDespertar(new Date("2026-12-16T09:00:00Z"), null, CONFIG);
    expect(alvo.toISOString()).toBe("2026-12-16T11:05:00.000Z");
  });
});
