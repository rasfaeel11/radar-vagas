/**
 * Regras (AGENTS.md §5):
 * - termo eliminatório no título → descartada
 * - título bate com titulosBons → +20 (uma vez)
 * - cada termo de stackForte (título, descrição ou labels) → +10, máx. +40
 * - cada termo de stackOk → +5, máx. +15
 * - nível dentro de niveis → +15
 * - remoto → +15 (de qualquer lugar) · híbrido em local aceito → +10
 * - híbrido ou presencial fora dos locais aceitos (ou sem local) → descartada
 *   (sem `local`, a cidade é procurada no título: "[Recife - Híbrido] Dev Júnior")
 * - termo eliminatório só na descrição/labels → −25 (uma vez, não elimina)
 *
 * Termos casam como palavra/expressão inteira, comparando textos normalizados.
 */
import { normalizarTexto } from "./normalizar.js";
import { contemTermo, termosEncontrados } from "./termos.js";
import type { Perfil, ResultadoPontuacao, Vaga } from "./tipos.js";

const PONTOS_TITULO = 20;
const PONTOS_STACK_FORTE = 10;
const TETO_STACK_FORTE = 40;
const PONTOS_STACK_OK = 5;
const TETO_STACK_OK = 15;
const PONTOS_NIVEL = 15;
const PONTOS_REMOTO = 15;
const PONTOS_HIBRIDO_LOCAL = 10;
const PENALIDADE_ELIMINATORIO = -25;

function normalizarTermos(termos: readonly string[]): string[] {
  return termos.map(normalizarTexto).filter((t) => t !== "");
}

function descartar(motivo: string): ResultadoPontuacao {
  return { score: 0, descartada: true, motivos: [motivo] };
}

export function pontuar(vaga: Vaga, perfil: Perfil): ResultadoPontuacao {
  const titulo = vaga.tituloNormalizado;
  const resto = [vaga.descricaoNormalizada, ...vaga.labels];
  const tudo = [titulo, ...resto];

  const eliminatorios = normalizarTermos(perfil.eliminatorios);
  const eliminatorioNoTitulo = eliminatorios.find((t) => contemTermo(titulo, t));
  if (eliminatorioNoTitulo) {
    return descartar(`eliminatório no título: ${eliminatorioNoTitulo}`);
  }

  // Sem local estruturado (comum nas issues do GitHub), a cidade costuma estar no título,
  // muitas vezes numa tag "[Recife - Híbrido]" que o título normalizado não tem.
  const local = normalizarTexto(vaga.local ?? vaga.titulo);
  const noLocalAceito = normalizarTermos(perfil.locaisPresencialAceito).some((t) =>
    contemTermo(local, t),
  );
  if ((vaga.modalidade === "presencial" || vaga.modalidade === "hibrido") && !noLocalAceito) {
    const modalidade = vaga.modalidade === "hibrido" ? "híbrido" : "presencial";
    return descartar(`${modalidade} fora dos locais aceitos (${vaga.local ?? "sem local"})`);
  }

  let score = 0;
  const motivos: string[] = [];
  const somar = (pontos: number, motivo: string): void => {
    score += pontos;
    motivos.push(`${motivo} (${pontos > 0 ? "+" : ""}${pontos})`);
  };

  const tituloBom = normalizarTermos(perfil.titulosBons).find((t) => contemTermo(titulo, t));
  if (tituloBom) somar(PONTOS_TITULO, `título compatível: ${tituloBom}`);

  const fortes = termosEncontrados(tudo, normalizarTermos(perfil.stackForte));
  if (fortes.length > 0) {
    somar(
      Math.min(fortes.length * PONTOS_STACK_FORTE, TETO_STACK_FORTE),
      `stack forte: ${fortes.join(", ")}`,
    );
  }

  const ok = termosEncontrados(tudo, normalizarTermos(perfil.stackOk));
  if (ok.length > 0) {
    somar(Math.min(ok.length * PONTOS_STACK_OK, TETO_STACK_OK), `stack ok: ${ok.join(", ")}`);
  }

  if (perfil.niveis.includes(vaga.nivel)) somar(PONTOS_NIVEL, `nível ${vaga.nivel}`);

  if (vaga.modalidade === "remoto" && perfil.modalidades.includes("remoto")) {
    somar(PONTOS_REMOTO, "remoto");
  } else if (
    vaga.modalidade === "hibrido" &&
    noLocalAceito &&
    perfil.modalidades.includes("hibrido")
  ) {
    somar(PONTOS_HIBRIDO_LOCAL, `híbrido em ${vaga.local ?? "local aceito (pelo título)"}`);
  }

  const eliminatoriosNoResto = termosEncontrados(resto, eliminatorios);
  if (eliminatoriosNoResto.length > 0) {
    somar(PENALIDADE_ELIMINATORIO, `pede ${eliminatoriosNoResto.join(", ")}`);
  }

  return { score, descartada: false, motivos };
}
