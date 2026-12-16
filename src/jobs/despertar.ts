import { dataHoraLocal } from "./ciclo.js";

/**
 * "Despertador" do resumo da manhã. O agendador do GitHub atrasa ou pula as
 * rodadas da manhã (em dez/2026 houve dias sem nenhuma rodada depois das 5h),
 * então cada ciclo calcula quando deve sair o próximo resumo e o workflow
 * `despertador.yml` espera até lá e dispara o ciclo por workflow_dispatch, que
 * o GITHUB_TOKEN pode fazer sem token pessoal. Veja docs/deploy.md.
 */

/** Minutos depois de HORA_RESUMO em que o despertador dispara o ciclo. */
export const MINUTO_DESPERTAR = 5;

export interface ConfigDespertar {
  horaResumo: number;
  timezone: string;
}

/** Diferença (ms) entre o relógio local do fuso e o UTC no instante dado. */
function deslocamentoFuso(instante: Date, timezone: string): number {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instante);
  const valor = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value ?? "0");
  const comoUtc = Date.UTC(
    valor("year"),
    valor("month") - 1,
    valor("day"),
    valor("hour"),
    valor("minute"),
    valor("second"),
  );
  return comoUtc - Math.floor(instante.getTime() / 1000) * 1000;
}

/** Instante UTC de um horário local (dia AAAA-MM-DD, hora, minuto) no fuso. */
export function instanteLocal(dia: string, hora: number, minuto: number, timezone: string): Date {
  const [ano, mes, d] = dia.split("-").map(Number);
  const comoUtc = Date.UTC(ano ?? 0, (mes ?? 1) - 1, d ?? 1, hora, minuto);
  // Duas passadas acertam a hora mesmo perto de troca de horário de verão.
  let palpite = comoUtc - deslocamentoFuso(new Date(comoUtc), timezone);
  palpite = comoUtc - deslocamentoFuso(new Date(palpite), timezone);
  return new Date(palpite);
}

function diaSeguinte(dia: string): string {
  const [ano, mes, d] = dia.split("-").map(Number);
  return new Date(Date.UTC(ano ?? 0, (mes ?? 1) - 1, (d ?? 1) + 1)).toISOString().slice(0, 10);
}

/**
 * Próximo instante em que o despertador deve disparar o ciclo: hoje às
 * HORA_RESUMO:05 se ainda não deu a hora e o resumo de hoje não saiu; senão,
 * amanhã no mesmo horário.
 */
export function calcularDespertar(
  agora: Date,
  ultimoResumoDia: string | null,
  config: ConfigDespertar,
): Date {
  const { dia, hora } = dataHoraLocal(agora, config.timezone);
  const hojeAinda = hora < config.horaResumo && ultimoResumoDia !== dia;
  const alvoDia = hojeAinda ? dia : diaSeguinte(dia);
  return instanteLocal(alvoDia, config.horaResumo, MINUTO_DESPERTAR, config.timezone);
}
