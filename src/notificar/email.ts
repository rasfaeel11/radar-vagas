import nodemailer from "nodemailer";
import type { ConfigEmail } from "../config/env.js";
import type { Modalidade } from "../core/tipos.js";
import { extrairEmailCandidatura } from "../fila/formato.js";
import type { RepositorioVagas, VagaSalva } from "../store/tipos.js";
import { escaparHtmlTelegram as escaparHtml } from "./formatar.js";
import { MS_JANELA_RESUMO } from "./janela.js";

const LIMITE_PADRAO_PERFIL = 15;

const ROTULO_MODALIDADE: Record<Modalidade, string> = {
  remoto: "Remoto",
  hibrido: "Híbrido",
  presencial: "Presencial",
  desconhecida: "Modalidade não informada",
};

const ROTULO_PERFIL: Record<string, string> = {
  dev: "Dev",
  suporte: "Suporte",
};

export interface MensagemEmail {
  assunto: string;
  texto: string;
  html: string;
}

/** Quem de fato manda o e-mail. Injetável para testes. */
export interface EnviadorEmail {
  enviar(mensagem: MensagemEmail & { para: string }): Promise<void>;
}

export interface GrupoResumo {
  perfil: string;
  vagas: readonly VagaSalva[];
}

function rotuloPerfil(perfil: string): string {
  return ROTULO_PERFIL[perfil] ?? perfil;
}

function dataCurta(agora: Date, timezone: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: timezone,
    day: "2-digit",
    month: "2-digit",
  }).format(agora);
}

/**
 * Monta o e-mail do resumo diário: uma seção por perfil, cada vaga com título,
 * empresa, modalidade, score, os 2 primeiros motivos, o e-mail de candidatura
 * (quando a descrição pede currículo por e-mail) e o link.
 */
export function montarEmailResumo(
  grupos: readonly GrupoResumo[],
  agora: Date,
  timezone = "America/Recife",
): MensagemEmail {
  const comVagas = grupos.filter((g) => g.vagas.length > 0);
  const total = comVagas.reduce((soma, g) => soma + g.vagas.length, 0);
  const assunto = `Radar de vagas: ${total} ${total === 1 ? "vaga nova" : "vagas novas"} (${dataCurta(agora, timezone)})`;

  const texto: string[] = [];
  const html: string[] = [
    '<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:640px">',
  ];

  for (const grupo of comVagas) {
    const titulo = `${rotuloPerfil(grupo.perfil)} (${grupo.vagas.length})`;
    texto.push(titulo, "");
    html.push(`<h2 style="font-size:18px;margin:24px 0 8px">${escaparHtml(titulo)}</h2>`);

    for (const vaga of grupo.vagas) {
      const detalhes = `${vaga.empresa} • ${ROTULO_MODALIDADE[vaga.modalidade]} • Score ${vaga.score ?? 0}`;
      const motivos = vaga.motivos.slice(0, 2);
      const email = extrairEmailCandidatura(vaga.descricao);

      texto.push(`- ${vaga.titulo}`, `  ${detalhes}`);
      for (const motivo of motivos) texto.push(`  • ${motivo}`);
      if (email) texto.push(`  Candidatura por e-mail: ${email}`);
      texto.push(`  ${vaga.url}`, "");

      html.push('<div style="margin:0 0 16px">');
      html.push(
        `<a href="${escaparHtml(vaga.url)}" style="font-weight:600;font-size:15px">${escaparHtml(vaga.titulo)}</a>`,
      );
      html.push(`<div style="color:#555">${escaparHtml(detalhes)}</div>`);
      for (const motivo of motivos) {
        html.push(`<div style="color:#555;font-size:13px">• ${escaparHtml(motivo)}</div>`);
      }
      if (email) {
        html.push(
          `<div style="font-size:13px">Candidatura por e-mail: ${escaparHtml(email)}</div>`,
        );
      }
      html.push("</div>");
    }
  }

  html.push("</div>");
  return { assunto, texto: texto.join("\n").trimEnd() + "\n", html: html.join("\n") };
}

/** Enviador SMTP (Gmail por padrão: smtp.gmail.com:465 com senha de app). */
export function criarEnviadorSmtp(config: ConfigEmail): EnviadorEmail {
  const transporte = nodemailer.createTransport({
    host: config.host,
    port: config.porta,
    secure: config.porta === 465,
    auth: { user: config.usuario, pass: config.senha },
  });
  return {
    async enviar(mensagem) {
      await transporte.sendMail({
        from: { name: "Radar de vagas", address: config.usuario },
        to: mensagem.para,
        subject: mensagem.assunto,
        text: mensagem.texto,
        html: mensagem.html,
      });
    },
  };
}

export interface OpcoesResumoEmail {
  enviador: EnviadorEmail;
  para: string;
  repo: RepositorioVagas;
  perfis: readonly string[];
  agora: Date;
  timezone?: string;
  limitePorPerfil?: number;
  /**
   * Marca as vagas como enviadas (tabela `envios`). Desligue quando o Telegram
   * também estiver ativo: ele roda depois e faz o registro.
   */
  registrarEnvios: boolean;
}

export interface ResultadoResumoEmail {
  enviadosPorPerfil: Record<string, number>;
  totalEnviados: number;
  /** `false` quando não havia vaga nova (nenhum e-mail sai). */
  enviou: boolean;
}

/**
 * Envia um único e-mail com as vagas não enviadas dos últimos 3 dias (por score,
 * até `limitePorPerfil` por perfil). Sem vaga nova, não manda nada.
 */
export async function enviarResumoEmail(opcoes: OpcoesResumoEmail): Promise<ResultadoResumoEmail> {
  const limite = opcoes.limitePorPerfil ?? LIMITE_PADRAO_PERFIL;
  const desde = new Date(opcoes.agora.getTime() - MS_JANELA_RESUMO);

  const grupos: GrupoResumo[] = opcoes.perfis.map((perfil) => ({
    perfil,
    vagas: opcoes.repo.listarNaoEnviadas(perfil, desde, limite),
  }));

  const enviadosPorPerfil = Object.fromEntries(grupos.map((g) => [g.perfil, g.vagas.length]));
  const totalEnviados = grupos.reduce((soma, g) => soma + g.vagas.length, 0);
  if (totalEnviados === 0) {
    return { enviadosPorPerfil, totalEnviados, enviou: false };
  }

  const mensagem = montarEmailResumo(grupos, opcoes.agora, opcoes.timezone);
  await opcoes.enviador.enviar({ ...mensagem, para: opcoes.para });

  if (opcoes.registrarEnvios) {
    for (const grupo of grupos) {
      for (const vaga of grupo.vagas) {
        opcoes.repo.registrarEnvio(vaga.id, grupo.perfil, opcoes.agora);
      }
    }
  }

  return { enviadosPorPerfil, totalEnviados, enviou: true };
}
