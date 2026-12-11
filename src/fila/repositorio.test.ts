import { describe, expect, it } from "vitest";
import type { FetchFn } from "../fontes/tipos.js";
import { criarClienteRepoFila, ErroConflito } from "./repositorio.js";

function fetchFalso(respostas: Response[]) {
  const chamadas: Array<{ url: string; init?: RequestInit }> = [];
  const fn: FetchFn = (input, init) => {
    chamadas.push({ url: String(input), init });
    const r = respostas.shift();
    if (!r) throw new Error("chamada inesperada");
    return Promise.resolve(r);
  };
  return { fn, chamadas };
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

describe("criarClienteRepoFila", () => {
  it("lê arquivo em base64 com token e devolve null no 404", async () => {
    const { fn, chamadas } = fetchFalso([
      json({ sha: "abc", encoding: "base64", content: Buffer.from("[]\n").toString("base64") }),
      json({ message: "Not Found" }, 404),
    ]);
    const cliente = criarClienteRepoFila({ repo: "dono/fila", token: "tk", fetchFn: fn });

    expect(await cliente.lerArquivo("fila.json")).toEqual({ conteudo: "[]\n", sha: "abc" });
    expect(await cliente.lerArquivo("candidaturas.json")).toBeNull();
    expect(chamadas[0]?.url).toBe("https://api.github.com/repos/dono/fila/contents/fila.json");
    expect((chamadas[0]?.init?.headers as Record<string, string>).Authorization).toBe("Bearer tk");
  });

  it("grava com PUT, conteúdo em base64 e sha quando atualiza", async () => {
    const { fn, chamadas } = fetchFalso([json({}, 200), json({}, 201)]);
    const cliente = criarClienteRepoFila({ repo: "dono/fila", token: "tk", fetchFn: fn });

    await cliente.gravarArquivo("fila.json", "olá", "msg", "abc");
    await cliente.gravarArquivo("candidaturas.json", "[]", "msg");

    const corpo1 = JSON.parse(String(chamadas[0]?.init?.body)) as Record<string, string>;
    expect(chamadas[0]?.init?.method).toBe("PUT");
    expect(corpo1).toEqual({
      message: "msg",
      content: Buffer.from("olá").toString("base64"),
      sha: "abc",
    });
    const corpo2 = JSON.parse(String(chamadas[1]?.init?.body)) as Record<string, string>;
    expect(corpo2.sha).toBeUndefined();
  });

  it("lança erro em HTTP de falha e em repo malformado", async () => {
    const { fn } = fetchFalso([json({}, 401), json({}, 409)]);
    const cliente = criarClienteRepoFila({ repo: "dono/fila", token: "tk", fetchFn: fn });
    await expect(cliente.lerArquivo("fila.json")).rejects.toThrow(/HTTP 401/);
    await expect(cliente.gravarArquivo("fila.json", "x", "m", "s")).rejects.toBeInstanceOf(
      ErroConflito,
    );
    expect(() => criarClienteRepoFila({ repo: "https://github.com/x", token: "tk" })).toThrow(
      /FILA_REPO/,
    );
  });
});
