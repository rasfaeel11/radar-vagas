import { describe, expect, it } from "vitest";
import type { VagaSalva } from "../store/tipos.js";
import { lerCandidaturas, montarFila } from "./formato.js";

const VAGA: VagaSalva = {
  id: "greenhouse:nubank:123",
  fonte: "greenhouse",
  origem: "nubank",
  url: "https://boards.greenhouse.io/nubank/jobs/123",
  titulo: "Software Engineer Jr",
  empresa: "Nubank",
  descricao: "descrição longa que não vai para a fila",
  labels: [],
  local: "São Paulo",
  nivel: "junior",
  modalidade: "remoto",
  contrato: "clt",
  publicadaEm: "2026-12-10T10:00:00.000Z",
  coletadaEm: "2026-12-10T12:00:00.000Z",
  perfil: "dev",
  score: 75,
  motivos: ["título compatível (+20)", "remoto (+15)"],
};

describe("montarFila", () => {
  it("leva só o necessário para se candidatar (id, título, empresa, link)", () => {
    expect(montarFila([VAGA], new Date("2026-12-11T06:00:00Z"))).toEqual({
      geradaEm: "2026-12-11T06:00:00.000Z",
      vagas: [
        {
          id: "greenhouse:nubank:123",
          titulo: "Software Engineer Jr",
          empresa: "Nubank",
          url: "https://boards.greenhouse.io/nubank/jobs/123",
        },
      ],
    });
  });
});

describe("lerCandidaturas", () => {
  it("valida e normaliza; separa as malformadas como vieram", () => {
    const ruim = { vagaId: "x", status: "aplicada" };
    const texto = JSON.stringify([
      { vagaId: "greenhouse:nubank:123", status: "enviada", data: "2026-12-11T04:15:00-03:00" },
      { vagaId: "github:backend-br/vagas:9", status: "enviada", via: "Email", motivo: "" },
      { vagaId: "lever:neon:1", status: "manual", motivo: "CAPTCHA" },
      ruim,
      { status: "enviada" },
    ]);

    const { validas, invalidas } = lerCandidaturas(texto);
    expect(validas).toEqual([
      {
        vagaId: "greenhouse:nubank:123",
        status: "enviada",
        motivo: null,
        via: null,
        data: "2026-12-11T07:15:00.000Z",
      },
      {
        vagaId: "github:backend-br/vagas:9",
        status: "enviada",
        motivo: null,
        via: "email",
        data: null,
      },
      { vagaId: "lever:neon:1", status: "manual", motivo: "CAPTCHA", via: null, data: null },
    ]);
    expect(invalidas.map((i) => i.indice)).toEqual([3, 4]);
    expect(invalidas[0]?.bruto).toEqual(ruim);
  });

  it("lança erro para JSON inválido ou que não seja array", () => {
    expect(() => lerCandidaturas("{")).toThrow(/JSON válido/);
    expect(() => lerCandidaturas('{"candidaturas": []}')).toThrow(/array/);
  });
});
