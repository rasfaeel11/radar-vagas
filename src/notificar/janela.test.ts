import { describe, expect, it } from "vitest";
import type { Vaga } from "../core/tipos.js";
import { abrirBanco, criarRepositorio } from "../store/banco.js";
import { enviarResumoEmail, type EnviadorEmail, type MensagemEmail } from "./email.js";

const AGORA = new Date("2026-12-15T11:00:00.000Z"); // 08:00 em Recife

function criarVaga(id: string): Vaga {
  return {
    id,
    fonte: "gupy",
    origem: "portal",
    url: `https://example.com/${id}`,
    titulo: `Vaga ${id}`,
    tituloNormalizado: `vaga ${id}`,
    empresa: `Empresa ${id}`,
    empresaNormalizada: `empresa ${id}`,
    descricao: "Suporte técnico",
    descricaoNormalizada: "suporte tecnico",
    labels: [],
    local: null,
    nivel: "junior",
    modalidade: "remoto",
    contrato: "clt",
    publicadaEm: "2026-12-12T12:00:00.000Z",
  };
}

function enviadorMemoria() {
  const enviados: (MensagemEmail & { para: string })[] = [];
  const enviador: EnviadorEmail = {
    enviar: (mensagem) => {
      enviados.push(mensagem);
      return Promise.resolve();
    },
  };
  return { enviador, enviados };
}

describe("janela do resumo", () => {
  it("inclui vaga não enviada coletada há 2 dias (dia sem rodada) e ignora a de 4 dias", async () => {
    const repo = criarRepositorio(abrirBanco(":memory:"));
    repo.salvarVagas(
      [{ vaga: criarVaga("ha-2-dias"), perfil: "suporte", score: 60, motivos: [] }],
      new Date("2026-12-13T13:03:00.000Z"),
    );
    repo.salvarVagas(
      [{ vaga: criarVaga("ha-4-dias"), perfil: "suporte", score: 90, motivos: [] }],
      new Date("2026-12-11T10:00:00.000Z"),
    );
    const { enviador, enviados } = enviadorMemoria();

    const opcoes = {
      enviador,
      para: "eu@example.com",
      repo,
      perfis: ["dev", "suporte"],
      agora: AGORA,
      registrarEnvios: true,
    };
    const res = await enviarResumoEmail(opcoes);

    expect(res).toMatchObject({ enviou: true, totalEnviados: 1 });
    expect(enviados[0]?.texto).toContain("Vaga ha-2-dias");
    expect(enviados[0]?.texto).not.toContain("Vaga ha-4-dias");

    // Segunda rodada no mesmo dia não reenvia
    const res2 = await enviarResumoEmail(opcoes);
    expect(res2).toMatchObject({ enviou: false, totalEnviados: 0 });
  });
});
