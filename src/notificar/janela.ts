/**
 * Até quantos dias para trás o resumo procura vagas ainda não enviadas.
 * Era 24h, mas o GitHub Actions às vezes passa o dia inteiro sem rodar; aí as vagas
 * coletadas na véspera nunca chegavam. Repetição não acontece: cada envio fica
 * registrado em `envios` e a vaga não volta.
 */
export const JANELA_RESUMO_DIAS = 3;
export const MS_JANELA_RESUMO = JANELA_RESUMO_DIAS * 24 * 60 * 60 * 1000;
