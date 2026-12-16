# AGENTS.md — radar-vagas

Instruções para **qualquer agente de IA** (Claude, Codex, Copilot, Gemini, Cursor, etc.) que trabalhe neste repositório. Este arquivo é a fonte da verdade. `CLAUDE.md` e afins apenas apontam para cá.

> Projeto open-source (licença MIT). Não commite segredos, dados pessoais ou o banco local.

---

## 1. O que é

Agregador pessoal de vagas. Puxa vagas de **fontes abertas**, filtra pelo perfil, dá um **score** para cada uma e manda um **resumo diário por e-mail** (Telegram é opcional). A **candidatura é automática**, feita pelo **Claude Duet** (agente da Anthropic com navegador próprio), que lê a fila de vagas num repositório privado do GitHub.

Toda manhã chega um e-mail com as vagas novas (ainda não enviadas, coletadas nos últimos 3 dias) que passaram no filtro, ordenadas por score (com o e-mail de candidatura quando a vaga pede currículo por e-mail). Quem usar o Telegram recebe as mesmas vagas lá, com os botões **Apliquei** e **Descartar**; o que é clicado fica registrado.

### Candidatura automática (Claude Duet)

O radar-vagas **não controla o navegador**. O Duet não tem API; a integração é por arquivos num **repositório privado** (veja `docs/duet.md`):

- `fila.json` — o ciclo publica as melhores vagas pendentes (score ≥ 40, sem ação, sem candidatura registrada): id, título, empresa, link, perfil e o e-mail de envio do CV quando a descrição pedir.
- `candidaturas.json` — o Duet registra cada tentativa (`vagaId`, `status`, opcionais). O ciclo importa, completa com os dados do banco e esvazia o arquivo; `enviada` vira `apliquei` em `acoes`.

O Duet **prepara as candidaturas de madrugada** (rascunho de e-mail quando a vaga pede CV por e-mail, lista de formulários e `manual` para o resto) e **envia só depois do ok do autor, de manhã**. Ele trabalha só nas vagas da fila e não busca vagas por conta própria. Os arquivos são enxutos de propósito, para gastar poucos tokens.

### Fora do escopo (de propósito)

- **Scraping** de LinkedIn, Indeed, Glassdoor e Gupy pelo código do radar-vagas (as fontes continuam só abertas). O Duet só abre esses sites quando o link de uma vaga da fila leva até eles.
- Burlar CAPTCHA ou outra verificação anti-robô: essas vagas ficam como `manual`.
- Dados pessoais (CV, telefone, respostas de formulário) no repositório público ou no `fila.json`. O CV fica só no Duet.

---

## 2. `pontuar` e `normalizar`

Estas duas funções eram reservadas ao autor como treino de TypeScript (regra de estudo). Em 11/12/2026 o autor decidiu que um agente as implementasse, e a regra deixou de valer para elas. Os testes de `pontuar.test.ts` e `normalizar.test.ts` continuam sendo a especificação: mude o comportamento só junto com os testes e com a tabela de pontuação da seção 5.

---

## 3. Stack

- Node.js (LTS) + **TypeScript** (strict)
- **better-sqlite3** para persistência
- **node-cron** para agendamento
- Bot do Telegram: **grammY** (TypeScript nativo, suporte a tópicos via `message_thread_id`)
- **Vitest** para testes
- `fetch` nativo para HTTP

## 4. Estrutura

```
src/
  core/        funções puras: normalizar, deduplicar, pontuar. Sem I/O.
  fontes/      um adaptador por fonte (github.ts, greenhouse.ts, lever.ts, pandape.ts, gupy.ts)
  store/       SQLite (better-sqlite3): vagas, envios, acoes
  notificar/   resumo diário por e-mail (nodemailer/SMTP) e bot do Telegram (botões)
  jobs/        coleta agendada (node-cron), resumo e ciclo (modo GitHub Actions)
  fila/        fila de candidatura do Duet (repo privado: fila.json e candidaturas.json)
config/
  perfis.json      perfis "dev" e "suporte"
  empresas.json    empresas do Greenhouse, do Lever e do Pandapé, e termos da Gupy (preenchido à mão)
```

### Busca de termos

`src/core/termos.ts` casa termos como palavra ou expressão inteira em texto normalizado ("node" casa em "node.js", "dev" não casa em "devops"). `pontuar` e `normalizarVaga` usam essa busca.

### Regras de arquitetura

- `core/` é **puro**: sem rede, sem disco, sem `Date.now()` implícito (receba a data por parâmetro). Fácil de testar.
- Cada fonte é um adaptador que devolve `VagaBruta[]`. **Adicionar fonte nova = criar um arquivo novo em `fontes/`**, sem mexer no núcleo.
- Segredos só via `.env` (veja `.env.example`).

---

## 5. Regras de negócio

### Fontes (só abertas)

| Fonte                                                             | Endpoint                                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| GitHub (vagas = issues com labels de nível, modalidade, contrato) | `GET /repos/{owner}/{repo}/issues?state=open&since=<ISO>` com token pessoal    |
| Greenhouse (board público por empresa)                            | `GET https://boards-api.greenhouse.io/v1/boards/{empresa}/jobs?content=true`   |
| Lever (board público por empresa)                                 | `GET https://api.lever.co/v0/postings/{empresa}?mode=json`                     |
| Pandapé/InfoJobs (página pública de vagas por empresa, HTML)      | `GET https://{empresa}.pandape.infojobs.com.br/?PageNumber=N` e `/Detail/{id}` |
| Gupy (busca aberta do portal, não oficial)                        | `GET https://portal.gupy.io/api/job-search/jobs?jobName=<termo>&offset=N`      |

Repos do GitHub: `backend-br/vagas`, `frontendbr/vagas` e outros da mesma família que estiverem ativos.

### Deduplicação

Mesma **empresa** + **título normalizado** (minúsculas, sem acento, sem "vaga para") nos **últimos 14 dias** = duplicata.

### Pontuação (sugerida, ajustar após ver vagas reais)

| Critério                                                              | Pontos                                           |
| --------------------------------------------------------------------- | ------------------------------------------------ |
| Termo eliminatório no título                                          | vaga descartada                                  |
| Título bate com `titulosBons`                                         | +20                                              |
| Cada termo de `stackForte` na descrição                               | +10 (máx. +40)                                   |
| Cada termo de `stackOk`                                               | +5 (máx. +15)                                    |
| Nível dentro de `niveis`                                              | +15                                              |
| Remoto                                                                | +15                                              |
| Híbrido em local aceito (Grande Recife)                               | +10                                              |
| Híbrido ou presencial fora de `locaisPresencialAceito` (ou sem local) | descartada                                       |
| Termo eliminatório só na descrição                                    | −25 (não elimina: "não exigimos 3 anos" é comum) |

`locaisPresencialAceito` lista as cidades da Região Metropolitana do Recife; remoto passa de qualquer lugar. Local de Recife, híbrido e presencial: quando a vaga não tem `local` (comum nas issues do GitHub), a cidade é procurada no **título original**, inclusive na tag `[Recife - Híbrido]`.

A vaga entra no resumo do perfil em que tiver o **maior score**, desde que seja **≥ 40**. Pontuar deve devolver também os **motivos** (lista legível de por que ganhou/perdeu pontos).

### Resumo por e-mail

- Às **8h** (modo GitHub Actions), um e-mail só com até **15 vagas por perfil**, cada uma com título, empresa, modalidade, score, os 2 primeiros motivos, o e-mail de candidatura (se a vaga pedir) e o link.
- SMTP via `nodemailer` (Gmail com senha de app por padrão). Sem vaga nova, nenhum e-mail sai.
- Com Telegram também ativo, o e-mail sai primeiro e o Telegram registra os envios (as duas saídas mostram as mesmas vagas).

### Telegram (opcional)

- Grupo privado com **Tópicos** ativados: tópico "DEV" e tópico "Suporte". Envio com `message_thread_id` (IDs no `.env`).
- Resumo diário às **8h**: até **15 vagas por tópico**, cada uma com título, empresa, modalidade, score, os 2 primeiros motivos e o link.
- Botões inline: **Apliquei** / **Descartar** → grava em `acoes (vaga_id, acao, data)`.
- Comando `/semana`: recebidas, aplicadas e descartadas **por fonte**.
- **Segurança**: só responde ao grupo e ao usuário configurados no `.env`; ignora qualquer outro.

---

## 6. Convenções

- **Idioma**: código de domínio em português (`vaga`, `pontuar`, `fonte`), como na especificação. Commits e docs em português.
- **Commits**: [Conventional Commits](https://www.conventionalcommits.org/pt-br/), **um commit por mudança lógica**: `feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`. Escopo opcional: `feat(fontes): ...`.
- Agentes devem identificar a autoria no rodapé do commit (`Co-Authored-By: ...`) quando aplicável.
- Antes de commitar: `npm run typecheck` e `npm test` passando.
- Não adicione dependências sem necessidade clara; prefira a stdlib.
- Atualize a seção **TODO** abaixo ao concluir um item (marque `[x]`).

---

## 7. TODO — escopo geral do MVP

### Fase 0 — Validação das fontes (antes de codar)

- [x] Confirmar que `backend-br/vagas` está ativo (issues recentes) e anotar o formato real dos labels
- [x] Confirmar `frontendbr/vagas` e anotar labels
- [x] Levantar outros repos da mesma família que estejam ativos
- [x] Testar endpoint do Greenhouse com 1 empresa real e anotar o formato
- [x] Testar endpoint do Lever com 1 empresa real e anotar o formato
- [x] Registrar os achados em `docs/fontes.md`

### Fase 1 — Setup do projeto

- [x] `package.json`, TypeScript strict, `tsconfig.json`
- [x] Vitest configurado (`npm test`)
- [x] Scripts: `dev`, `build`, `start`, `test`, `typecheck`, `lint`
- [x] ESLint + Prettier
- [x] Carregamento e validação do `.env`
- [x] Carregamento e validação de `config/perfis.json` e `config/empresas.json`
- [x] CI no GitHub Actions (typecheck + testes)

### Fase 2 — Tipos e núcleo (`src/core/`)

- [x] Tipos: `VagaBruta`, `Vaga`, `Perfil`, `ResultadoPontuacao` (score + motivos + descartada)
- [x] **[agente]** Testes de `normalizar` com casos de vaga real
- [x] Implementar `normalizar` (feito por agente, a pedido do autor)
- [x] **[agente]** Testes de `pontuar` com casos de vaga real
- [x] Implementar `pontuar` (feito por agente, a pedido do autor)
- [x] `deduplicar` (empresa + título normalizado, janela de 14 dias) + testes
- [x] `escolherPerfil` (maior score, mínimo 40) + testes

### Fase 3 — Fontes (`src/fontes/`)

- [x] Interface comum do adaptador (`buscar(desde: Date): Promise<VagaBruta[]>`)
- [x] `github.ts` (issues + labels → nível, modalidade, contrato) com token
- [x] `greenhouse.ts` lendo empresas de `config/empresas.json`
- [x] `lever.ts` lendo empresas de `config/empresas.json`
- [x] `pandape.ts` (InfoJobs) lendo empresas de `config/empresas.json`
- [x] `gupy.ts` lendo os termos de `config/empresas.json`
- [x] Tratamento de erro por fonte (uma fonte falhando não derruba as outras)
- [x] Testes com fixtures (JSON real salvo, sem rede)

### Fase 4 — Persistência (`src/store/`)

- [x] Schema SQLite: `vagas`, `envios`, `acoes (vaga_id, acao, data)`
- [x] Migrações simples
- [x] Inserir vagas novas e consultar as das últimas 24h não enviadas
- [x] Registrar envios e ações
- [x] Consulta agregada para `/semana` (por fonte)

### Fase 5 — Telegram (`src/notificar/`)

- [x] Bot com token do `.env`
- [x] Filtro de segurança (só grupo e usuário do `.env`)
- [x] Formatação da vaga (título, empresa, modalidade, score, 2 motivos, link)
- [x] Envio por tópico (`message_thread_id`), até 15 vagas por tópico, ordenadas por score
- [x] Botões inline Apliquei / Descartar → grava em `acoes` e atualiza a mensagem
- [x] Comando `/semana`

### Fase 6 — Jobs (`src/jobs/`)

- [x] Coleta agendada (node-cron): fontes → normalizar → deduplicar → pontuar → salvar
- [x] Resumo diário às 8h (fuso America/Recife)
- [x] Logs simples de cada execução

### Fase 7 — Deploy e operação

- [x] Escolher onde rodar: **GitHub Actions** (`ciclo.yml` a cada 15 min, banco criptografado no branch `dados`); modo servidor 24h segue disponível (`docs/deploy.md`)
- [x] Despertador do resumo (`despertador.yml`): cada ciclo agenda o próximo resumo, porque o agendador do GitHub pula as rodadas da manhã
- [x] Backup do SQLite (diário via `CRON_BACKUP`, rotação, `npm run backup`)
- [x] Documentar setup do bot e do grupo com Tópicos no README

### Fase 8 — Candidatura automática (Claude Duet)

- [x] Atualizar escopo (AGENTS.md, README)
- [x] Tabela `candidaturas` e consulta da fila
- [x] Publicar `fila.json` e importar `candidaturas.json` do repo privado no ciclo
- [x] `docs/duet.md`: setup do repo privado, token e instrução da tarefa diária do Duet
- [ ] **[autor]** Criar o repo privado, o token e a tarefa no Duet
- [ ] Mostrar as candidaturas do Duet no resumo do Telegram

### Depois do MVP (ideias, não fazer agora)

- [ ] Ajustar pesos da pontuação com base em vagas reais e no histórico de `acoes`
- [ ] Novas fontes abertas (novos adaptadores)
