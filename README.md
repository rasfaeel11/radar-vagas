# radar-vagas

Agregador pessoal de vagas, open-source. Puxa vagas de **fontes abertas** (repositórios de vagas no GitHub, boards públicos do Greenhouse e do Lever), filtra por perfil, dá um score para cada vaga e manda um **resumo diário no Telegram** com botões **Apliquei** / **Descartar**.

A candidatura continua manual. Não faz scraping de LinkedIn, Indeed, Glassdoor ou Gupy.

> 🚧 Quase pronto: falta só a implementação de `normalizar` e `pontuar`, que o autor escreve à mão (veja a regra de estudo no [AGENTS.md](./AGENTS.md)). Até lá a coleta registra erro nos logs.

## Como funciona

1. **Coleta**: cada fonte é um adaptador em `src/fontes/` que devolve `VagaBruta[]`.
2. **Núcleo** (`src/core/`, funções puras): normaliza, deduplica (empresa + título nos últimos 14 dias) e pontua contra os perfis de `config/perfis.json`.
3. **Store**: SQLite com vagas, envios e ações.
4. **Telegram**: às 8h, até 15 vagas por tópico (DEV / Suporte), com score ≥ 40. Comando `/semana` mostra qual fonte rende.

## Requisitos

- Node.js 22+ (ou Docker)
- Um bot do Telegram e um grupo privado com Tópicos
- Opcional: token pessoal do GitHub (evita o rate limit de 60 req/h)

## Configuração

```bash
npm ci
cp .env.example .env   # preencha os tokens e IDs (passo a passo abaixo)
```

- `config/perfis.json`: termos, níveis e modalidades de cada perfil.
- `config/empresas.json`: slugs das empresas no Greenhouse e no Lever.
- `config/repos.json`: repositórios de vagas do GitHub.

### 1. Criar o bot

1. No Telegram, fale com o [@BotFather](https://t.me/BotFather) e mande `/newbot`.
2. Escolha nome e username; copie o token para `TELEGRAM_BOT_TOKEN`.
3. Ainda no BotFather: `/setprivacy` → escolha o bot → **Disable**, para ele enxergar os comandos no grupo.
4. Opcional: `/setcommands` → `semana - recebidas, aplicadas e descartadas por fonte`.

### 2. Criar o grupo com Tópicos

1. Crie um grupo **privado** e adicione o bot.
2. Configurações do grupo → ative **Tópicos** (o grupo vira supergrupo).
3. Crie os tópicos **DEV** e **Suporte**.
4. Torne o bot **administrador** com permissão de enviar mensagens nos tópicos.

### 3. Descobrir os IDs

Com o app **parado** (senão ele consome as atualizações), mande uma mensagem em cada tópico e abra no navegador:

```
https://api.telegram.org/bot<SEU_TOKEN>/getUpdates
```

Em cada `message`:

| Campo               | Vai para                                           |
| ------------------- | -------------------------------------------------- |
| `chat.id` (`-100…`) | `TELEGRAM_CHAT_ID`                                 |
| `from.id`           | `TELEGRAM_USER_ID` (só você usa botões e comandos) |
| `message_thread_id` | `TELEGRAM_TOPICO_DEV` / `TELEGRAM_TOPICO_SUPORTE`  |

Alternativa para o tópico: copie o link de uma mensagem dele (`t.me/c/<chat>/<tópico>/<msg>`); o número do meio é o `message_thread_id`.

O bot ignora qualquer chat e usuário diferentes dos configurados.

## Rodando

```bash
npm run dev      # desenvolvimento (tsx watch)
npm run build && npm start   # produção
npm run backup   # backup manual do SQLite (após o build)
```

Por padrão (fuso `America/Recife`): coleta a cada 3h, resumo às 8h, backup às 3h30. Tudo ajustável no `.env` (`CRON_COLETA`, `CRON_RESUMO`, `CRON_BACKUP`).

Para colocar num servidor (Docker, systemd, Raspberry, Fly.io) e cuidar dos backups, veja [docs/deploy.md](./docs/deploy.md).

## Desenvolvimento

```bash
npm test          # Vitest
npm run typecheck
npm run lint
```

## Contribuindo

Pull requests são bem-vindos. Use [Conventional Commits](https://www.conventionalcommits.org/pt-br/) e leia o [AGENTS.md](./AGENTS.md), que vale para humanos e IAs.

## Licença

[MIT](./LICENSE)
