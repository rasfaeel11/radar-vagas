# radar-vagas

Agregador pessoal de vagas, open-source. Puxa vagas de **fontes abertas** (repositórios de vagas no GitHub, boards públicos do Greenhouse e do Lever), filtra por perfil, dá um score para cada vaga e manda um **resumo diário no Telegram** com botões **Apliquei** / **Descartar**.

**Candidatura com o [Claude Duet](https://claude.com/resources/articles/claude-duet-waitlist-lifted)**: o ciclo publica a fila das melhores vagas num repositório privado, de madrugada o Duet prepara os e-mails de candidatura e, de manhã, você aprova o envio com um toque e recebe o resumo. Setup em [docs/duet.md](./docs/duet.md). O código em si não faz scraping de LinkedIn, Indeed, Glassdoor ou Gupy.

> 🚧 Quase pronto: falta só a implementação de `normalizar` e `pontuar`, que o autor escreve à mão (veja a regra de estudo no [AGENTS.md](./AGENTS.md)). Até lá a coleta registra erro nos logs.

## Como funciona

1. **Coleta**: cada fonte é um adaptador em `src/fontes/` que devolve `VagaBruta[]`.
2. **Núcleo** (`src/core/`, funções puras): normaliza, deduplica (empresa + título nos últimos 14 dias) e pontua contra os perfis de `config/perfis.json`.
3. **Store**: SQLite com vagas, envios e ações.
4. **Telegram**: às 8h, até 15 vagas por tópico (DEV / Suporte), com score ≥ 40. Comando `/semana` mostra qual fonte rende.
5. **Fila do Duet** (opcional): a cada ciclo publica `fila.json` no repo privado e importa (e esvazia) o `candidaturas.json` que o Duet preenche.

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

O bot roda **no GitHub Actions** (grátis, sem servidor): a cada 15 min ele processa os cliques do Telegram, coleta a cada 3h e manda o resumo às 8h. O banco fica criptografado no branch `dados`. Configure uma vez:

```bash
npm run configurar:actions                    # precisa do gh logado e do .env preenchido
gh workflow run ciclo.yml -f forcar=resumo    # teste
```

Detalhes, segurança e o modo alternativo com servidor 24h (`npm start`, Docker, systemd) em [docs/deploy.md](./docs/deploy.md).

## Usando em dois computadores (trabalho e casa)

Como o bot roda no GitHub, nenhum computador precisa ficar ligado. Os PCs servem só para programar e consultar os dados.

1. **Primeira vez em cada PC**: `git clone` e `npm ci` (Node 22, veja `.nvmrc`).
2. **Copie o `.env`** do primeiro PC para o outro por um canal privado (gerenciador de senhas, pendrive). Ele não vai para o git, e sem a `DB_CHAVE` dele o outro PC não abre o banco.
3. **Ao começar num PC**: `git pull`. **Ao sair**: commit e `git push`.
4. **Ver os dados**: `npm run build && npm run dados:baixar -- --forcar` baixa o banco mais recente.
5. **Não rode `npm start` nem `npm run dev` com o bot de verdade**: eles disputam as mensagens com o Actions. Para testar o bot localmente, crie um segundo bot no BotFather e use o token dele num `.env` à parte.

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
