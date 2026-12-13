import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { criarFonteGupy, criarFontesGupy } from "./gupy.js";
import type { FetchFn } from "./tipos.js";

const FIXTURE = readFileSync(
  path.resolve(import.meta.dirname, "__fixtures__/gupy-pagina.json"),
  "utf-8",
);

function respostaJson(corpo: unknown, status = 200): Response {
  return new Response(typeof corpo === "string" ? corpo : JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const DESDE = new Date("2026-12-04T00:00:00Z");

describe("criarFonteGupy", () => {
  it("converte as vagas da fixture, pula confidencial e antigas", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => respostaJson(FIXTURE));
    const fonte = criarFonteGupy(["desenvolvedor"], { fetchFn: fetchMock });

    const vagas = await fonte.buscar(DESDE);

    expect(fonte.nome).toBe("gupy:portal");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://portal.gupy.io/api/job-search/jobs?jobName=desenvolvedor&offset=0&limit=100",
      expect.any(Object),
    );

    expect(vagas).toHaveLength(2);
    expect(vagas[0]).toEqual({
      fonte: "gupy",
      origem: "portal",
      idExterno: "9100001",
      titulo: "Desenvolvedor(a) Backend Júnior - Node.js",
      empresa: "Empresa Exemplo Tech",
      descricao: expect.stringContaining("TypeScript") as string,
      url: "https://exemplotech.gupy.io/job/9100001?jobBoardSource=gupy_portal",
      local: "Recife - Pernambuco",
      labels: ["Efetivo CLT"],
      modalidadeBruta: "hybrid",
      publicadaEm: "2026-12-11T14:00:00.000Z",
    });
    expect(vagas[0]?.descricao).not.toContain("<p>");
    expect(vagas[0]?.descricao).toContain("Benefícios & VR.");

    // sem workplaceType, isRemoteWork vira "remote"; local vazio vira null
    expect(vagas[1]?.modalidadeBruta).toBe("remote");
    expect(vagas[1]?.local).toBeNull();
    expect(vagas[1]?.labels).toEqual(["PJ"]);
  });

  it("junta vários termos sem repetir a mesma vaga", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => respostaJson(FIXTURE));
    const fonte = criarFonteGupy(["desenvolvedor", "backend"], { fetchFn: fetchMock });

    const vagas = await fonte.buscar(DESDE);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(vagas.map((v) => v.idExterno)).toEqual(["9100001", "9100002"]);
  });

  it("pagina enquanto a página vem cheia, até o limite de páginas", async () => {
    const cheia = {
      data: Array.from({ length: 100 }, (_, i) => ({
        id: 1000 + i,
        name: `Vaga ${i}`,
        careerPageName: "X",
        publishedDate: "2026-12-11T10:00:00.000Z",
        jobUrl: `https://x.gupy.io/job/${1000 + i}`,
      })),
    };
    const fetchMock = vi.fn<FetchFn>(async () => respostaJson(cheia));
    const fonte = criarFonteGupy(["dev"], { fetchFn: fetchMock, maxPaginas: 2 });

    const vagas = await fonte.buscar(DESDE);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("offset=100");
    expect(vagas).toHaveLength(100);
  });

  it("lança erro em HTTP de falha", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => respostaJson({}, 503));
    const fonte = criarFonteGupy(["dev"], { fetchFn: fetchMock });
    await expect(fonte.buscar(DESDE)).rejects.toThrow(/HTTP 503/);
  });

  it("lança erro quando a resposta não tem a lista data", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => respostaJson({ jobs: [] }));
    const fonte = criarFonteGupy(["dev"], { fetchFn: fetchMock });
    await expect(fonte.buscar(DESDE)).rejects.toThrow(/mudou o formato/);
  });

  it("lança erro quando há vagas mas nenhuma com data legível", async () => {
    const fetchMock = vi.fn<FetchFn>(async () =>
      respostaJson({ data: [{ id: 1, name: "Dev", jobUrl: "https://x.gupy.io/job/1" }] }),
    );
    const fonte = criarFonteGupy(["dev"], { fetchFn: fetchMock });
    await expect(fonte.buscar(DESDE)).rejects.toThrow(/data de publicação/);
  });

  it("registra por termo quantas vagas vieram e quantas estão na janela", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => respostaJson(FIXTURE));
    const linhas: string[] = [];
    const fonte = criarFonteGupy(["desenvolvedor"], {
      fetchFn: fetchMock,
      log: (m) => linhas.push(m),
    });

    await fonte.buscar(DESDE);

    expect(linhas).toEqual([
      '[gupy] "desenvolvedor": 4 vaga(s) na resposta, 3 na janela, mais recente 2026-12-11T14:00:00.000Z',
    ]);
  });

  it("lista vazia não é erro", async () => {
    const fetchMock = vi.fn<FetchFn>(async () => respostaJson({ data: [] }));
    const fonte = criarFonteGupy(["dev"], { fetchFn: fetchMock });
    await expect(fonte.buscar(DESDE)).resolves.toEqual([]);
  });
});

describe("criarFontesGupy", () => {
  it("não cria fonte sem termos", () => {
    expect(criarFontesGupy([])).toEqual([]);
    expect(criarFontesGupy(["dev"]).map((f) => f.nome)).toEqual(["gupy:portal"]);
  });
});
