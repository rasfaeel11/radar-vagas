#!/usr/bin/env node
/**
 * Configura o modo GitHub Actions a partir do seu .env local:
 *   - gera DB_CHAVE (se ainda não existir) e grava no .env;
 *   - envia a DB_CHAVE e os segredos do aviso (e-mail e/ou Telegram) para o repositório;
 *   - define as variáveis HORA_RESUMO, INTERVALO_COLETA_HORAS e CICLO_ATIVO=true;
 *   - se FILA_REPO e FILA_TOKEN estiverem no .env, configura a fila do Claude Duet.
 *
 * Requisitos: GitHub CLI (gh) logado com acesso ao repositório.
 * Uso: npm run configurar:actions
 *
 * Os valores vão para o gh via stdin; nada é impresso na tela.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const ARQUIVO_ENV = ".env";
const SEGREDOS_TELEGRAM = [
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
  "TELEGRAM_USER_ID",
  "TELEGRAM_TOPICO_DEV",
  "TELEGRAM_TOPICO_SUPORTE",
];
const SEGREDOS_EMAIL = ["SMTP_USUARIO", "SMTP_SENHA"];

function falhar(mensagem) {
  console.error(`✗ ${mensagem}`);
  process.exit(1);
}

function gh(args, input) {
  const r = spawnSync("gh", args, { input, encoding: "utf8", shell: false });
  if (r.error)
    falhar(`não consegui rodar o gh (${r.error.message}). Instale: https://cli.github.com`);
  if (r.status !== 0) falhar(`gh ${args.slice(0, 3).join(" ")} falhou: ${r.stderr.trim()}`);
  return r.stdout.trim();
}

if (!existsSync(ARQUIVO_ENV)) falhar("crie o .env primeiro (cp .env.example .env) e preencha");
gh(["auth", "status"]);

let texto = readFileSync(ARQUIVO_ENV, "utf8");
process.loadEnvFile(ARQUIVO_ENV);

if (!process.env.DB_CHAVE?.trim()) {
  const chave = randomBytes(32).toString("base64url");
  texto = /^DB_CHAVE=.*$/m.test(texto)
    ? texto.replace(/^DB_CHAVE=.*$/m, `DB_CHAVE=${chave}`)
    : `${texto.trimEnd()}\nDB_CHAVE=${chave}\n`;
  writeFileSync(ARQUIVO_ENV, texto);
  process.env.DB_CHAVE = chave;
  console.log("✓ DB_CHAVE gerada e salva no .env (copie o .env para o outro computador)");
}

const preenchido = (nome) => Boolean(process.env[nome]?.trim());

/** Grupo inteiro preenchido → true; vazio → false; pela metade → erro. */
function grupoAtivo(nomes, grupo) {
  const faltando = nomes.filter((n) => !preenchido(n));
  if (faltando.length === 0) return true;
  if (faltando.length === nomes.length) return false;
  falhar(`${grupo} pela metade: preencha no .env ${faltando.join(", ")} (ou deixe o grupo vazio)`);
}

const comEmail = grupoAtivo(SEGREDOS_EMAIL, "e-mail");
const comTelegram = grupoAtivo(SEGREDOS_TELEGRAM, "Telegram");
if (!comEmail && !comTelegram) {
  falhar("configure um aviso no .env: SMTP_USUARIO e SMTP_SENHA (e-mail) ou os TELEGRAM_*");
}

const segredos = [
  "DB_CHAVE",
  ...(comEmail ? SEGREDOS_EMAIL : []),
  ...(comEmail && preenchido("EMAIL_PARA") ? ["EMAIL_PARA"] : []),
  ...(comTelegram ? SEGREDOS_TELEGRAM : []),
];
for (const nome of segredos) {
  gh(["secret", "set", nome], process.env[nome].trim());
  console.log(`✓ segredo ${nome}`);
}

const filaRepo = process.env.FILA_REPO?.trim();
const filaToken = process.env.FILA_TOKEN?.trim();
if (filaRepo && filaToken) {
  gh(["secret", "set", "FILA_TOKEN"], filaToken);
  console.log("✓ segredo FILA_TOKEN");
} else if (filaRepo || filaToken) {
  falhar(
    "para a fila do Duet preencha FILA_REPO e FILA_TOKEN juntos no .env (ou deixe os dois vazios)",
  );
}

const variaveis = {
  HORA_RESUMO: process.env.HORA_RESUMO?.trim() || "8",
  INTERVALO_COLETA_HORAS: process.env.INTERVALO_COLETA_HORAS?.trim() || "3",
  CICLO_ATIVO: "true",
  ...(comEmail && preenchido("SMTP_HOST") ? { SMTP_HOST: process.env.SMTP_HOST.trim() } : {}),
  ...(comEmail && preenchido("SMTP_PORTA") ? { SMTP_PORTA: process.env.SMTP_PORTA.trim() } : {}),
  ...(filaRepo && filaToken
    ? {
        FILA_REPO: filaRepo,
        FILA_TAMANHO: process.env.FILA_TAMANHO?.trim() || "20",
        FILA_DIAS: process.env.FILA_DIAS?.trim() || "7",
      }
    : {}),
};
for (const [nome, valor] of Object.entries(variaveis)) {
  gh(["variable", "set", nome, "--body", valor]);
  console.log(`✓ variável ${nome}=${valor}`);
}

console.log(`
Pronto. O workflow "ciclo" roda sozinho a cada 15 min.
Aviso: ${[comEmail && "e-mail", comTelegram && "Telegram"].filter(Boolean).join(" + ")}
Para testar agora:  gh workflow run ciclo.yml -f forcar=tudo
Acompanhar:         gh run watch${
  comTelegram
    ? '\n\n⚠ Não rode "npm start" com este mesmo bot enquanto o modo Actions estiver ativo.'
    : ""
}`);
