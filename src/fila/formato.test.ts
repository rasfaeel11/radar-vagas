import { describe, expect, it } from "vitest";
import type { Perfil } from "../core/tipos.js";
import type { VagaSalva } from "../store/tipos.js";
import { lerCandidaturas, montarFila } from "./formato.js";

const PERFIL: Perfil = {
  titulosBons: ["desenvolvedor"],
  stackForte: ["typescript"],
  stackOk: ["sql"],
  eliminatorios: ["senior"],
  niveis: ["junior"],
  modalidades: ["remoto"],
  locaisPresencialAceito: ["recife"],
};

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
  it("monta a fila com perfis e vagas, sem descrição", () => {
    const fila = montarFila([VAGA], { dev: PERFIL }, new Date("2026-12-11T11:00:00Z"));
    expect(fila).toMatchObject({
      versao: 1,
      geradaEm: "2026-12-11T11:00:00.000Z",
      perfis: { dev: PERFIL },
      vagas: [
        {
          id: "greenhouse:nubank:123",
          titulo: "Software Engineer Jr",
          empresa: "Nubank",
          url: "https://boards.greenhouse.io/nubank/jobs/123",
          perfil: "dev",
          score: 75,
          motivos: ["título compatível (+20)", "remoto (+15)"],
        },
      ],
    });
    expect(fila.instrucoes).toContain("candidaturas.json");
    expect(JSON.stringify(fila)).not.toContain("descrição longa");
  });
});

describe("lerCandidaturas", () => {
  it("valida, normaliza e ignora só as entradas malformadas", () => {
    const texto = JSON.stringify([
      {
        url: "https://boards.greenhouse.io/nubank/jobs/123",
        vagaId: "greenhouse:nubank:123",
        titulo: "Software Engineer Jr",
        empresa: "Nubank",
        site: "Greenhouse",
        status: "enviada",
        data: "2026-12-11T09:15:00-03:00",
      },
      {
        url: "https://www.linkedin.com/jobs/view/999",
        vagaId: "",
        titulo: "Dev Júnior",
        empresa: "Acme",
        site: "linkedin",
        status: "manual",
        motivo: "CAPTCHA",
        data: "2026-12-11T09:20:00-03:00",
      },
      { url: "não é url", titulo: "x", empresa: "y", site: "z", status: "enviada", data: "ontem" },
      {
        url: "https://ex.com/1",
        titulo: "x",
        empresa: "y",
        site: "z",
        status: "aplicada",
        data: "2026-12-11",
      },
    ]);

    const { validas, invalidas } = lerCandidaturas(texto);
    expect(validas).toEqual([
      {
        url: "https://boards.greenhouse.io/nubank/jobs/123",
        vagaId: "greenhouse:nubank:123",
        titulo: "Software Engineer Jr",
        empresa: "Nubank",
        site: "greenhouse",
        status: "enviada",
        motivo: null,
        data: "2026-12-11T12:15:00.000Z",
      },
      {
        url: "https://www.linkedin.com/jobs/view/999",
        vagaId: null,
        titulo: "Dev Júnior",
        empresa: "Acme",
        site: "linkedin",
        status: "manual",
        motivo: "CAPTCHA",
        data: "2026-12-11T12:20:00.000Z",
      },
    ]);
    expect(invalidas.map((i) => i.indice)).toEqual([2, 3]);
  });

  it("lança erro para JSON inválido ou que não seja array", () => {
    expect(() => lerCandidaturas("{")).toThrow(/JSON válido/);
    expect(() => lerCandidaturas('{"candidaturas": []}')).toThrow(/array/);
  });
});
