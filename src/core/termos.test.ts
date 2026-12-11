import { describe, expect, it } from "vitest";
import { contemTermo, posicaoTermo, termosEncontrados } from "./termos.js";

describe("termos", () => {
  it("casa só palavra ou expressão inteira", () => {
    expect(contemTermo("experiencia com node.js", "node")).toBe(true);
    expect(contemTermo("devops engineer", "dev")).toBe(false);
    expect(contemTermo("experiencia com postgresql", "postgres")).toBe(false);
    expect(contemTermo("desenvolvedor c# pleno", "c#")).toBe(true);
    expect(contemTermo("tech lead node", "tech lead")).toBe(true);
  });

  it("acha a ocorrência inteira mesmo depois de uma colada", () => {
    expect(posicaoTermo("devops e dev", "dev")).toBe(9);
    expect(posicaoTermo("qualquer", "")).toBe(-1);
  });

  it("devolve os termos encontrados na ordem do perfil", () => {
    expect(termosEncontrados(["react native", "sql"], ["sql", "react", "rust"])).toEqual([
      "sql",
      "react",
    ]);
  });
});
