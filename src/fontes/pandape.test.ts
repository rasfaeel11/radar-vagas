import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { criarFontePandape, interpretarData, lerDescricao, lerListagem } from "./pandape.js";
import type { FetchFn } from "./tipos.js";

const fixture = (nome: string) =>
  readFileSync(path.resolve(import.meta.dirname, "__fixtures__", nome), "utf-8");

const PAGINA1 = fixture("pandape-pagina1.html");
const PAGINA2 = fixture("pandape-pagina2.html");
const DETALHE = fixture("pandape-detalhe.html");

const EMPRESA = { slug: "drumattos", nome: "Grupo Drumattos" };
// 11/12/2026 17h em Recife
const AGORA = new Date("2026-12-11T20:00:00Z");

describe("lerListagem", () => {
  it("extrai id, título, local, modalidade, contrato, jornada e data dos cards", () => {
    const { cards, ultima } = lerListagem(PAGINA1);
    expect(ultima).toBe(false);
    expect(cards.map((c) => c.id)).toEqual(["4023994", "4015659"]);
    expect(cards[1]).toEqual({
      id: "4015659",
      titulo: "ESTÁGIO ADMINISTRATIVO (FOCO EM DADOS) - RECIFE",
      local: "Recife - PE",
      modalidade: "Presencial",
      contrato: "Estágio",
      jornada: "Parcial manhãs",
      data: "09 dez",
    });
  });

  it("marca a última página por IsLast ou por não ter cards", () => {
    expect(lerListagem('<input name="IsLast" value="True" />').ultima).toBe(true);
    expect(lerListagem("<html></html>").ultima).toBe(true);
  });
});

describe("lerDescricao", () => {
  it("pega o bloco da descrição, sem formação exigida nem 'Sobre a empresa'", () => {
    const texto = lerDescricao(DETALHE);
    expect(texto).toMatch(/^Sobre a vaga\n/);
    expect(texto).toContain("Power BI");
    expect(texto).not.toContain("Sobre Grupo Drumattos");
    expect(lerDescricao("<html></html>")).toBe("");
  });
});

describe("interpretarData", () => {
  it("converte '09 dez' para 00:00 de Recife, com o ano deduzido", () => {
    expect(interpretarData("09 dez", AGORA)).toBe("2026-12-09T03:00:00.000Z");
    expect(interpretarData("Hoje", AGORA)).toBe("2026-12-11T03:00:00.000Z");
    expect(interpretarData("ontem", AGORA)).toBe("2026-12-10T03:00:00.000Z");
    expect(interpretarData("3 mar 2025", AGORA)).toBe("2025-03-03T03:00:00.000Z");
  });

  it("data que cairia no futuro é do ano anterior (dezembro visto em janeiro)", () => {
    expect(interpretarData("28 dez", new Date("2027-01-05T12:00:00Z"))).toBe(
      "2026-12-28T03:00:00.000Z",
    );
  });

  it("formato desconhecido devolve null", () => {
    expect(interpretarData("há 3 dias", AGORA)).toBeNull();
    expect(interpretarData("09 xyz", AGORA)).toBeNull();
  });
});

describe("criarFontePandape", () => {
  function prepararFetch() {
    return vi.fn<FetchFn>(async (input) => {
      const url = String(input);
      const corpo = url.endsWith("PageNumber=1")
        ? PAGINA1
        : url.endsWith("PageNumber=2")
          ? PAGINA2
          : url.includes("/Detail/")
            ? DETALHE
            : "";
      return new Response(corpo, { status: corpo ? 200 : 404 });
    });
  }

  it("lê as páginas até chegar em vagas antigas e busca o detalhe só das novas", async () => {
    const fetchMock = prepararFetch();
    const fonte = criarFontePandape(EMPRESA, { fetchFn: fetchMock, agora: () => AGORA });

    // desde 09/12 15h em Recife: a vaga do dia 09 entra (comparação por dia)
    const vagas = await fonte.buscar(new Date("2026-12-09T18:00:00Z"));

    expect(fonte.nome).toBe("pandape:drumattos");
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toEqual([
      "https://drumattos.pandape.infojobs.com.br/?PageNumber=1",
      "https://drumattos.pandape.infojobs.com.br/?PageNumber=2",
      "https://drumattos.pandape.infojobs.com.br/Detail/4023994",
      "https://drumattos.pandape.infojobs.com.br/Detail/4015659",
    ]);
    expect(vagas).toHaveLength(2);
    expect(vagas[1]).toMatchObject({
      fonte: "pandape",
      origem: "drumattos",
      idExterno: "4015659",
      titulo: "ESTÁGIO ADMINISTRATIVO (FOCO EM DADOS) - RECIFE",
      empresa: "Grupo Drumattos",
      url: "https://drumattos.pandape.infojobs.com.br/Detail/4015659",
      local: "Recife - PE",
      labels: ["Estágio", "Parcial manhãs"],
      modalidadeBruta: "Presencial",
      publicadaEm: "2026-12-09T03:00:00.000Z",
    });
    expect(vagas[1]?.descricao).toContain("Sobre a vaga");
  });

  it("para na primeira página quando ela já tem vaga antiga", async () => {
    const fetchMock = prepararFetch();
    const fonte = criarFontePandape(EMPRESA, { fetchFn: fetchMock, agora: () => AGORA });

    const vagas = await fonte.buscar(new Date("2026-12-10T20:00:00Z"));

    expect(vagas.map((v) => v.idExterno)).toEqual(["4023994"]);
    expect(fetchMock).toHaveBeenCalledTimes(2); // página 1 + 1 detalhe
  });

  it("lança erro em HTTP de falha e rejeita slug inválido", async () => {
    const fonte = criarFontePandape(EMPRESA, {
      fetchFn: async () => new Response("", { status: 503 }),
    });
    await expect(fonte.buscar(AGORA)).rejects.toThrow(/HTTP 503/);
    expect(() => criarFontePandape({ slug: "x.evil.com/", nome: "X" })).toThrow(/slug inválido/);
  });
});
