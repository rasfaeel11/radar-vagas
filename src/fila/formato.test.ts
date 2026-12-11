import { describe, expect, it } from "vitest";
import type { VagaSalva } from "../store/tipos.js";
import { extrairEmailCandidatura, lerCandidaturas, montarFila } from "./formato.js";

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
  it("leva só o necessário para se candidatar (id, título, empresa, link, perfil, e-mail)", () => {
    expect(montarFila([VAGA], new Date("2026-12-11T06:00:00Z"))).toEqual({
      geradaEm: "2026-12-11T06:00:00.000Z",
      vagas: [
        {
          id: "greenhouse:nubank:123",
          titulo: "Software Engineer Jr",
          empresa: "Nubank",
          url: "https://boards.greenhouse.io/nubank/jobs/123",
          perfil: "dev",
          email: null,
        },
      ],
    });
  });

  it("inclui o e-mail quando a vaga pede CV por e-mail", () => {
    const vaga: VagaSalva = {
      ...VAGA,
      perfil: "suporte",
      descricao:
        "## Como se candidatar\nEnvie seu currículo para vagas@empresa.com.br com o título da vaga.",
    };
    const fila = montarFila([vaga], new Date("2026-12-11T06:00:00Z"));
    expect(fila.vagas[0]).toMatchObject({ perfil: "suporte", email: "vagas@empresa.com.br" });
  });
});

describe("extrairEmailCandidatura", () => {
  it("pega o e-mail com pista de envio de CV antes dele", () => {
    const texto =
      "Dúvidas: contato@empresa.com\n\n## Como se candidatar\nMande seu CV para rh@empresa.com.";
    expect(extrairEmailCandidatura(texto)).toBe("rh@empresa.com");
  });

  it("aceita um único e-mail mesmo sem pista e normaliza para minúsculas", () => {
    expect(extrairEmailCandidatura("Fale com Talentos@Empresa.io")).toBe("talentos@empresa.io");
  });

  it("devolve null sem e-mail, com vários sem pista, ou só noreply/exemplo", () => {
    expect(extrairEmailCandidatura("Candidate-se pelo link abaixo")).toBeNull();
    expect(extrairEmailCandidatura("a@empresa.com ou b@empresa.com")).toBeNull();
    expect(
      extrairEmailCandidatura("Envie para noreply@empresa.com ou fulano@example.com"),
    ).toBeNull();
  });

  it("entende inglês", () => {
    expect(extrairEmailCandidatura("Please send your resume to jobs@startup.dev")).toBe(
      "jobs@startup.dev",
    );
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
