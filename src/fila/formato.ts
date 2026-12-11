import { z } from "zod";
import type { Perfil } from "../core/tipos.js";
import type { Candidatura, VagaSalva } from "../store/tipos.js";

/**
 * Formato dos arquivos trocados com o Claude Duet no repositório privado da fila.
 * Funções puras: sem rede, sem disco, data recebida por parâmetro.
 *
 *   fila.json          escrito pelo radar-vagas, lido pelo Duet
 *   candidaturas.json  escrito pelo Duet (um array), lido pelo radar-vagas
 */

export const ARQUIVO_FILA = "fila.json";
export const ARQUIVO_CANDIDATURAS = "candidaturas.json";

export interface VagaNaFila {
  /** Copie para `vagaId` em candidaturas.json. */
  id: string;
  titulo: string;
  empresa: string;
  url: string;
  perfil: string;
  score: number;
  motivos: string[];
  nivel: string;
  modalidade: string;
  contrato: string;
  local: string | null;
  publicadaEm: string;
}

export interface FilaDuet {
  versao: 1;
  geradaEm: string;
  /** Lembrete curto; a instrução completa fica na tarefa do Duet (docs/duet.md). */
  instrucoes: string;
  /** Critérios para o Duet buscar vagas no LinkedIn e em outros sites. */
  perfis: Record<string, Perfil>;
  vagas: VagaNaFila[];
}

const INSTRUCOES =
  "Candidate-se às vagas em ordem de score. Depois busque vagas no LinkedIn e em outros sites " +
  "que batam com os perfis. Registre cada tentativa em candidaturas.json (um objeto por vaga, " +
  "status enviada | manual | falhou | pulada; vagaId = id da fila, ou null fora dela). " +
  "CAPTCHA ou verificação anti-robô: status manual.";

export function montarFila(
  vagas: readonly VagaSalva[],
  perfis: Readonly<Record<string, Perfil>>,
  geradaEm: Date,
): FilaDuet {
  return {
    versao: 1,
    geradaEm: geradaEm.toISOString(),
    instrucoes: INSTRUCOES,
    perfis: { ...perfis },
    vagas: vagas.map((v) => ({
      id: v.id,
      titulo: v.titulo,
      empresa: v.empresa,
      url: v.url,
      perfil: v.perfil ?? "",
      score: v.score ?? 0,
      motivos: v.motivos,
      nivel: v.nivel,
      modalidade: v.modalidade,
      contrato: v.contrato,
      local: v.local,
      publicadaEm: v.publicadaEm,
    })),
  };
}

const textoObrigatorio = z.string().trim().min(1);

const candidaturaSchema = z.object({
  url: z.url(),
  vagaId: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null)),
  titulo: textoObrigatorio,
  empresa: textoObrigatorio,
  site: textoObrigatorio.transform((v) => v.toLowerCase()),
  status: z.enum(["enviada", "manual", "falhou", "pulada"]),
  motivo: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null)),
  data: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), "data inválida")
    .transform((v) => new Date(v).toISOString()),
});

export interface LeituraCandidaturas {
  validas: Candidatura[];
  /** Entradas ignoradas (posição no array + motivo), para o log. */
  invalidas: Array<{ indice: number; erro: string }>;
}

/**
 * Lê o candidaturas.json escrito pelo Duet. Uma entrada malformada é ignorada
 * sem descartar as outras; JSON inválido ou que não seja array lança erro.
 */
export function lerCandidaturas(texto: string): LeituraCandidaturas {
  let dados: unknown;
  try {
    dados = JSON.parse(texto);
  } catch {
    throw new Error(`${ARQUIVO_CANDIDATURAS} não é um JSON válido`);
  }
  if (!Array.isArray(dados)) {
    throw new Error(`${ARQUIVO_CANDIDATURAS} deve ser um array de candidaturas`);
  }

  const validas: Candidatura[] = [];
  const invalidas: LeituraCandidaturas["invalidas"] = [];
  dados.forEach((item, indice) => {
    const r = candidaturaSchema.safeParse(item);
    if (r.success) {
      validas.push(r.data);
    } else {
      invalidas.push({
        indice,
        erro: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      });
    }
  });
  return { validas, invalidas };
}
