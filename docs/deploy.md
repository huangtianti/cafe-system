# Put a cafe online

One cafe has its own copy of the app, its own database and its own web address. Do these steps once for each cafe.

There are two ways to get a safe `https://` address:

| | A. Cloud server | B. Computer or NAS in the cafe or office |
| --- | --- | --- |
| Good for | A paying cafe | A demo, or a cafe that wants its own computer |
| You need | A small Linux server (2 GB of memory) and a domain | A Linux computer or NAS with Docker that is always on, and a domain on Cloudflare |
| https comes from | Caddy, which is included | Cloudflare Tunnel, which is included |
| Open ports to the internet | 80 and 443 | None |

If the computer belongs to a company, ask its administrator before you start.

Only Linux is described here. Docker Desktop on Windows is fine for testing, but not for a real cafe.

## 1. Prepare the server

1. Install Docker: <https://docs.docker.com/engine/install/ubuntu/>. A NAS has its own Docker package.
2. Check it. You need version 2 or newer.

   ```bash
   docker compose version
   ```

3. Get the code.

   ```bash
   git clone https://github.com/huangtianti/cafe-system.git
   cd cafe-system
   ```

On some systems, every `docker` command needs `sudo` in front.

## 2. Make the .env file

This makes a new file with strong passwords. Run it only once for each cafe.

```bash
sed -e "s/change-me-database-password/$(openssl rand -hex 24)/" \
    -e "s/change-me-session-secret/$(openssl rand -hex 32)/" \
    -e "s/change-me-sample-password//" .env.example > .env
chmod 600 .env
nano .env
```

Change these lines in both cases:

```ini
APP_PORT=127.0.0.1:3000
COOKIE_SECURE=true
TRUST_PROXY=1
COMPOSE_FILE=docker-compose.yml:deploy/server.yml
```

`127.0.0.1` is important. Without it, people could go around the https proxy. If port 3000 is in use, choose another one, such as `127.0.0.1:3010`.

**A. Cloud server**

1. At your domain company, make an `A` record, such as `order.example.com`, with the server's address.
2. In the firewall, open only ports 22, 80 and 443.
3. Add to `.env`:

   ```ini
   COMPOSE_PROFILES=nightly-backup,caddy
   SITE_DOMAIN=order.example.com
   ```

**B. Computer or NAS**

1. In the Cloudflare dashboard, open **Networking**, then **Tunnels**, and create a tunnel.
2. Cloudflare shows a command with a long token. Do not run the command. Copy only the token.
3. Add to `.env`:

   ```ini
   COMPOSE_PROFILES=nightly-backup,tunnel
   TUNNEL_TOKEN=the-long-token
   ```

4. After step 3 below, open the tunnel in Cloudflare and add a route of the type **Published application**. Choose the hostname, and write `http://app:3000` as the service URL.

## 3. Start it

```bash
docker compose up -d --build
docker compose ps
docker compose exec app npm run create-owner -- sokha "Sokha Chan"
```

The last command shows the owner's password once. Write it down.

For a demo instead of a real cafe, put your own `SAMPLE_PASSWORD` in `.env`, then use `docker compose exec app npm run sample-data`. The app refuses the password from the README on an https site.

## 4. Check it before you give it to the cafe

- [ ] The address opens with `https://` and a lock.
- [ ] `http://SERVER-ADDRESS:3000` does **not** open from another computer.
- [ ] The owner can log in. Name, color, logo, exchange rate and KHQR picture are right.
- [ ] A small real payment to the KHQR picture arrives in the cafe's bank account.
- [ ] The table QR codes are printed **from the final address**. Codes that were printed from another address do not work.
- [ ] An order from a phone on mobile data reaches the cashier, the kitchen and Telegram.
- [ ] `docker compose run --rm backup list` shows a backup.
- [ ] You restored a backup once on your own computer.

## Update a cafe

```bash
docker compose run --rm backup now
git pull
docker compose build --pull app
docker compose pull --ignore-buildable
docker compose up -d
docker compose logs --tail 20 app
```

The last line should be "Cafe system is ready." Do this about once a month, also when the code did not change, to get security fixes for the other parts. It takes a minute, so choose a quiet time.

**Go back to the old version:** a new version can change the database, so put the backup back too.

```bash
docker compose stop app
git log --oneline -5
git checkout OLD-VERSION
docker compose run --rm backup list
docker compose run --rm backup restore FILE-NAME
docker compose up -d --build
```

To follow the newest version again later, run `git checkout main`.

## Keep a copy of the backups somewhere else

A backup every night goes into the `backups` folder, and each one is kept for 14 days. If the server breaks or is stolen, that folder is gone too. Copy it to your own computer each week, in PowerShell:

```powershell
scp -r USER@SERVER-ADDRESS:cafe-system/backups C:\cafe-backups
```

Also keep a copy of `.env` in a safe place, such as a password manager. A backup holds sales and password hashes, so do not send it by chat or email.
