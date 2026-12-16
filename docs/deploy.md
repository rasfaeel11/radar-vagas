# Deploy e operação

Há dois jeitos de rodar. **Escolhido: GitHub Actions** (grátis, sem servidor, funciona igual de qualquer computador).

| Modo                        | Como roda                                                            | Botões Apliquei/Descartar (Telegram) |
| --------------------------- | -------------------------------------------------------------------- | ------------------------------------ |
| **GitHub Actions** (padrão) | `npm run ciclo` a cada 15 min; banco criptografado no branch `dados` | registrados em até ~15 min           |
| Servidor 24h (VPS, Pi, Fly) | `npm start`: long polling + `node-cron`; banco em disco              | na hora                              |

O modo servidor precisa do Telegram; o resumo por e-mail é só no modo GitHub Actions.

**Nunca rode os dois ao mesmo tempo com o mesmo bot**: eles disputam as atualizações do Telegram e cada um teria um banco diferente.

## Modo GitHub Actions (recomendado)

O workflow [`.github/workflows/ciclo.yml`](../.github/workflows/ciclo.yml) está agendado a cada 15 min e, além disso, em horários fixos: de 3 em 3 horas (às :23) e cinco vezes entre 8h e 10h20 (horário de Recife). Em cada rodada ele:

1. baixa e decifra o banco do branch `dados` (`node dist/dados.js baixar`);
2. processa cliques e `/semana` pendentes no Telegram (só se o Telegram estiver configurado);
3. coleta se passaram `INTERVALO_COLETA_HORAS` (padrão 3h) desde a última;
4. envia o resumo (e-mail e/ou Telegram) se já passou de `HORA_RESUMO` (padrão 8h, America/Recife) e ele ainda não saiu hoje;
5. cifra e salva o banco de volta no branch `dados` (um commit só, sem histórico, com 7 backups rotativos, um por dia da semana).

Como as decisões usam o estado salvo no banco, atrasos do agendador do GitHub não fazem perder coleta nem resumo: o resumo sai na primeira rodada depois de `HORA_RESUMO`.

O GitHub não garante o agendamento. Em dez/2026, o "a cada 15 min" disparou só 1 ou 2 vezes por dia, e num dia a única rodada foi às 6:39, antes do resumo. Os horários fixos existem por isso, mas também podem atrasar.

Por isso há o **despertador** ([`.github/workflows/despertador.yml`](../.github/workflows/despertador.yml)). Ao fim de cada ciclo, o radar calcula a hora do próximo resumo (`HORA_RESUMO`:05 em Recife: hoje, se ainda não deu a hora, senão amanhã) e dispara o despertador com essa hora. O despertador espera até lá e dispara o ciclo por `workflow_dispatch`. Um job dura no máximo 6 h, então esperas maiores se encadeiam: depois de 5 h ele se agenda de novo com a mesma hora. Só um fica esperando (o mais novo cancela o anterior), e as rodadas do cron continuam como reserva e reativam a corrente se ela quebrar.

Não precisa de token pessoal nem de serviço externo: o `GITHUB_TOKEN` não dispara workflows por push, mas dispara por `workflow_dispatch`. O job que espera consome minutos do Actions, que são gratuitos em repositório público; em repositório privado, ele gastaria quase 24 h de minutos por dia.

Se mesmo assim falhar, um serviço externo de cron pode chamar `POST /repos/{dono}/{repo}/actions/workflows/ciclo.yml/dispatches` com um token fino que tenha só permissão de Actions nesse repo.

### Configurar (uma vez, em qualquer computador)

Pré-requisitos: [GitHub CLI](https://cli.github.com) logado (`gh auth login`) e o `.env` preenchido (veja o README).

```bash
npm ci
npm run configurar:actions
```

O script gera a `DB_CHAVE` (senha do banco) e salva no `.env`, envia a chave e os segredos do aviso (`SMTP_*`/`EMAIL_PARA` e/ou `TELEGRAM_*`) para o repositório e liga o workflow (`CICLO_ATIVO=true`). Os valores vão pelo stdin do `gh`; nada aparece na tela. Para ler as issues do GitHub o workflow usa o `GITHUB_TOKEN` automático do Actions, sem token pessoal.

Testar na hora:

```bash
gh workflow run ciclo.yml -f forcar=tudo
gh run watch
```

`forcar` aceita `nada`, `coleta`, `resumo` ou `tudo`. Cada coleta olha as vagas publicadas nos últimos 3 dias (o GitHub às vezes passa horas sem rodar, e a deduplicação impede que a mesma vaga chegue duas vezes). Para mudar esse padrão, crie a variável `JANELA_COLETA_DIAS` (1 a 30) em **Settings → Secrets and variables → Actions → Variables**. Para buscar vagas mais antigas só uma vez (por exemplo, na primeira vez ou depois de uma pausa), use `dias`: `gh workflow run ciclo.yml -f forcar=tudo -f dias=7`. Vagas que já estão no banco não voltam. Também dá para disparar pela aba **Actions → ciclo → Run workflow**.

### Segurança dos dados

O repositório é público, então o banco (que tem o que você aplicou/descartou) vai **criptografado** (AES-256-GCM, chave derivada por scrypt). Sem a `DB_CHAVE`, o branch `dados` é ilegível. Guarde a chave: ela fica no seu `.env` e no segredo do GitHub. Se perder, o banco antigo não abre mais (gere outra e o próximo ciclo começa do zero).

### Ver o banco no seu computador

```bash
npm run build
npm run dados:baixar -- --forcar
```

Abra o `data/radar.db` com qualquer cliente SQLite. É uma cópia: o que você mudar localmente **não** volta para o GitHub.

### Pausar, retomar e limites

- Pausar: `gh variable set CICLO_ATIVO --body false` (retomar: `true`).
- O GitHub desliga agendamentos de repositórios públicos após 60 dias sem atividade. O próprio workflow se reativa a cada execução, mas se aparecer desativado na aba Actions, clique em **Enable workflow**.
- Falhas (ex.: senha de app errada, Telegram fora do ar) deixam a execução vermelha e o GitHub avisa por e-mail. Se o resumo falhar, o próximo ciclo tenta de novo.

## Modo servidor 24h

Precisa de:

- Node.js 22+ (ou Docker)
- Disco persistente para o SQLite (`data/`)
- Saída para a internet (GitHub, Greenhouse, Lever, Telegram)

| Opção                             | Custo        | Prós                                           | Contras                                                 |
| --------------------------------- | ------------ | ---------------------------------------------- | ------------------------------------------------------- |
| VPS pequena (1 vCPU, 512 MB–1 GB) | ~US$ 4–6/mês | Simples, sempre ligada, Docker ou systemd      | Você cuida de atualizações do SO                        |
| Raspberry Pi em casa (64-bit)     | Só energia   | Grátis depois de comprar, dados ficam com você | Depende da internet/energia de casa; cartão SD desgasta |
| Fly.io (máquina + volume)         | Baixo, varia | Deploy com `fly deploy`, volume persistente    | Precisa configurar volume; 1 máquina só (SQLite local)  |

Para migrar do Actions para um servidor: `gh variable set CICLO_ATIVO --body false`, `npm run dados:baixar` no servidor e `npm start`.

### Opção A: Docker (VPS, Raspberry, Fly.io)

```bash
git clone https://github.com/rasfaeel11/radar-vagas.git && cd radar-vagas
cp .env.example .env    # preencha
docker build -t radar-vagas .
docker run -d --name radar-vagas --restart unless-stopped \
  --env-file .env -v "$PWD/data:/app/data" radar-vagas
docker logs -f radar-vagas
```

A imagem define `DB_PATH=/app/data/radar.db` e `BACKUP_DIR=/app/data/backups`; o volume `data/` guarda banco e backups. Para mudar perfis ou empresas sem rebuild, monte também `-v "$PWD/config:/app/config:ro"`.

No Fly.io: crie um volume (`fly volumes create dados --size 1`), monte-o em `/app/data` no `fly.toml` (`[mounts] source = "dados", destination = "/app/data"`), defina os segredos com `fly secrets set TELEGRAM_BOT_TOKEN=...` e mantenha `min_machines_running = 1` sem serviço HTTP.

### Opção B: Node direto + systemd (VPS ou Raspberry)

```bash
npm ci && npm run build
```

`/etc/systemd/system/radar-vagas.service`:

```ini
[Unit]
Description=radar-vagas
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=/opt/radar-vagas
ExecStart=/usr/bin/node dist/index.js
Restart=on-failure
User=radar
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now radar-vagas
journalctl -u radar-vagas -f
```

O `.env` é lido do `WorkingDirectory`. O app trata `SIGTERM` (para os jobs, o bot e fecha o banco).

### Backup do SQLite (modo servidor)

- **Automático**: todo dia às 3h30 (`CRON_BACKUP`) o app grava uma cópia consistente em `BACKUP_DIR` (padrão `./data/backups`) usando a API online do SQLite, segura com o app rodando e com WAL. Mantém os `BACKUP_MANTER` mais recentes (padrão 7).
- **Manual**: `npm run backup` (depois de `npm run build`), ou `docker exec radar-vagas node dist/backup.js`.
- **Fora da máquina**: os backups locais não protegem contra perda do disco. Copie `data/backups/` para outro lugar periodicamente, por exemplo com `rclone copy data/backups remoto:radar-vagas` num cron do sistema.

**Restaurar**: pare o app, substitua `data/radar.db` pelo backup desejado, apague `radar.db-wal` e `radar.db-shm` se existirem e suba de novo.

### Atualizar

```bash
git pull
docker build -t radar-vagas . && docker rm -f radar-vagas && docker run ...   # Docker
npm ci && npm run build && sudo systemctl restart radar-vagas                 # systemd
```

As migrações do banco são aplicadas sozinhas na inicialização.
