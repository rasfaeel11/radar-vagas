# Deploy e operação

O radar-vagas é um processo único e de longa duração: o bot do Telegram fica em _long polling_ e o `node-cron` dispara coleta, resumo e backup. Não precisa de porta aberta nem de domínio. Precisa de:

- Node.js 22+ (ou Docker)
- Disco persistente para o SQLite (`data/`)
- Saída para a internet (GitHub, Greenhouse, Lever, Telegram)

## Onde rodar

| Opção                             | Custo        | Prós                                           | Contras                                                 |
| --------------------------------- | ------------ | ---------------------------------------------- | ------------------------------------------------------- |
| VPS pequena (1 vCPU, 512 MB–1 GB) | ~US$ 4–6/mês | Simples, sempre ligada, Docker ou systemd      | Você cuida de atualizações do SO                        |
| Raspberry Pi em casa (64-bit)     | Só energia   | Grátis depois de comprar, dados ficam com você | Depende da internet/energia de casa; cartão SD desgasta |
| Fly.io (máquina + volume)         | Baixo, varia | Deploy com `fly deploy`, volume persistente    | Precisa configurar volume; 1 máquina só (SQLite local)  |

Qualquer uma serve: o consumo é mínimo. **Só rode uma instância por vez**, já que o long polling do Telegram e o SQLite local não suportam duas.

## Opção A: Docker (VPS, Raspberry, Fly.io)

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

## Opção B: Node direto + systemd (VPS ou Raspberry)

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

## Backup do SQLite

- **Automático**: todo dia às 3h30 (`CRON_BACKUP`) o app grava uma cópia consistente em `BACKUP_DIR` (padrão `./data/backups`) usando a API online do SQLite, segura com o app rodando e com WAL. Mantém os `BACKUP_MANTER` mais recentes (padrão 7).
- **Manual**: `npm run backup` (depois de `npm run build`), ou `docker exec radar-vagas node dist/backup.js`.
- **Fora da máquina**: os backups locais não protegem contra perda do disco. Copie `data/backups/` para outro lugar periodicamente, por exemplo com `rclone copy data/backups remoto:radar-vagas` num cron do sistema.

**Restaurar**: pare o app, substitua `data/radar.db` pelo backup desejado, apague `radar.db-wal` e `radar.db-shm` se existirem e suba de novo.

## Atualizar

```bash
git pull
docker build -t radar-vagas . && docker rm -f radar-vagas && docker run ...   # Docker
npm ci && npm run build && sudo systemctl restart radar-vagas                 # systemd
```

As migrações do banco são aplicadas sozinhas na inicialização.
