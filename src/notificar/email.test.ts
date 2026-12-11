import { describe, expect, it } from "vitest";
import type { VagaSalva } from "../store/tipos.js";
import { montarEmailResumo } from "./email.js";

const AGORA = new Date("2026-12-12T11:00:00.000Z"); // 08:00 em Recife

function vaga(parcial: Partial<VagaSalva> = {}): VagaSalva {
  return {
    id: "v1",
    fonte: "github",
    origem: "backend-br/vagas",
    url: "https://github.com/backend-br/vagas/issues/1",
    titulo: "Dev Node Júnior",
    empresa: "Acme",
    descricao: "Node e TypeScript.",
    labels: [],
    local: null,
    nivel: "junior",
    modalidade: "remoto",
    contrato: "clt",
    publicadaEm: "2026-12-12T06:00:00.000Z",
    coletadaEm: "2026-12-12T09:00:00.000Z",
    perfil: "dev",
    score: 75,
    motivos: ["título compatível: node (+20)", "remoto (+15)", "júnior (+10)"],
    ...parcial,
  };
}

describe("montarEmailResumo", () => {
  it("assunto com total e data local; uma seção por perfil com vaga", () => {
    const email = montarEmailResumo(
      [
        { perfil: "dev", vagas: [vaga(), vaga({ id: "v2", titulo: "Estágio Backend" })] },
        { perfil: "suporte", vagas: [] },
      ],
      AGORA,
    );

    expect(email.assunto).toBe("Radar de vagas: 2 vagas novas (12/12)");
    expect(email.texto).toContain("Dev (2)");
    expect(email.texto).not.toContain("Suporte");
    expect(email.texto).toContain("Acme • Remoto • Score 75");
    expect(email.texto).toContain("https://github.com/backend-br/vagas/issues/1");
    // só os 2 primeiros motivos
    expect(email.texto).toContain("remoto (+15)");
    expect(email.texto).not.toContain("júnior (+10)");
    expect(email.html).toContain('<a href="https://github.com/backend-br/vagas/issues/1"');
  });

  it("singular para 1 vaga", () => {
    const email = montarEmailResumo([{ perfil: "suporte", vagas: [vaga()] }], AGORA);
    expect(email.assunto).toBe("Radar de vagas: 1 vaga nova (12/12)");
    expect(email.texto).toContain("Suporte (1)");
  });

  it("mostra o e-mail de candidatura quando a descrição pede currículo por e-mail", () => {
    const email = montarEmailResumo(
      [
        {
          perfil: "dev",
          vagas: [vaga({ descricao: "Envie seu currículo para vagas@acme.com.br" })],
        },
      ],
      AGORA,
    );
    expect(email.texto).toContain("Candidatura por e-mail: vagas@acme.com.br");
    expect(email.html).toContain("Candidatura por e-mail: vagas@acme.com.br");
  });

  it("escapa HTML vindo da vaga", () => {
    const email = montarEmailResumo(
      [{ perfil: "dev", vagas: [vaga({ titulo: "<script>x</script>", empresa: "A & B" })] }],
      AGORA,
    );
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).toContain("A &amp; B");
  });
});
