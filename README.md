# Cafe system

A cafe ordering and management system. This is Phase A: setup, database and login.

## Run it on GitHub (no installation)

GitHub Codespaces gives you a computer in the browser that already has Docker.

1. On the repository page, press **Code**, then the **Codespaces** tab, then **Create codespace on main**.
2. Wait a few minutes. The first start builds everything.
3. The site opens in a new tab. If it does not, open the **Ports** tab at the bottom and press the globe icon next to port 3000.
4. Log in as `demo-owner`, `demo-cashier` or `demo-kitchen` with the password `demo-pass-2026`.

Keep port 3000 **private**, because this password is written here. Stop the codespace when you finish, because running time uses your free monthly hours: go to <https://github.com/codespaces>, press **...**, then **Stop codespace**.

To start the app again by hand, run `bash scripts/start-demo.sh` in the codespace terminal.

## Run it on your computer

Run all commands in **Windows PowerShell**.

You need [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/), open and running.

**The easy way:** double-click `start-demo.cmd`. It does all the steps below and opens the site.

**By hand:**

1. Go to the project folder. Change the path to match your computer.

   ```powershell
   cd C:\Projects\cafe-system
   ```

2. Make your `.env` file with random passwords.

   ```powershell
   $text = Get-Content .env.example -Raw
   $text = $text.Replace("change-me-database-password", [guid]::NewGuid().ToString("N"))
   $text = $text.Replace("change-me-session-secret", [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N"))
   $text = $text.Replace("change-me-sample-password", "demo-pass-2026")
   Set-Content .env $text -Encoding ascii -NoNewline
   ```

   `demo-pass-2026` is only for your own computer. Choose another `SAMPLE_PASSWORD` before other people can open the site.

3. Build and start.

   ```powershell
   docker compose up -d --build
   ```

4. Add the sample cafe and staff.

   ```powershell
   docker compose exec app npm run sample-data
   ```

5. Open <http://localhost:3000>. Log in as `demo-owner`, `demo-cashier` or `demo-kitchen` with the password `demo-pass-2026`.

## Everyday commands

| What you want | Command |
| --- | --- |
| Start, or use changed code or settings | `docker compose up -d --build` |
| Update the app each time you save a file | `docker compose watch` |
| Stop, and keep all data | `docker compose down` |
| See messages and errors | `docker compose logs -f app` |
| Run the tests | `docker compose exec app npm test` |
| Open the database | `docker compose exec db psql -U cafe cafe` |
| Create a real owner, or give an owner a new password | `docker compose exec app npm run create-owner -- sokha "Sokha Chan"` |

`docker compose down -v` also **deletes the database**. Use it only when you want to start again from zero.

## How it works

1. Docker starts two containers: `db` (PostgreSQL) and `app` (Node.js). Only the app can reach the database.
2. When the app starts, `src/server.js` checks `.env`, then runs any new `.sql` file in `db/migrations`, then opens the site.
3. Each request goes through the steps in `src/app.js`, from top to bottom: safety rules, public pages, who is logged in, then the page or the data.
4. **Login:** the server compares the password with its saved hash. If it matches, the browser gets a cookie with a random session number. The session itself is in the `sessions` table.
5. **Roles:** the server checks the role before it sends any page or data. Hiding a button is never the protection.

| Folder | What is inside |
| --- | --- |
| `db/migrations` | Changes to the database, in number order |
| `src/routes` | Receive the request |
| `src/services` | Make the decisions and talk to the database |
| `src/middleware` | Checks that run before the routes: login, roles, limits |
| `public` | What the browser shows, one folder per screen |
| `public/shared/words.js` | All English and Khmer text |
| `scripts` | Commands that you run by hand |
| `tests` | Automatic checks. They use their own temporary databases. |

## Common changes

- **Change a word on a screen:** edit `public/shared/words.js`, in both languages.
- **Change the database:** add a new file, such as `db/migrations/002_menu.sql`. Never edit a file that has already run.
- **Change the login limits:** edit `loginLimits` in `src/middleware/security.js`.
- **Change the cafe's name or color:** the owner screen gets this in Phase B. Until then, open the database and run:

  ```sql
  UPDATE settings SET cafe_name_en = 'New name', brand_color = '#0b5d4b';
  ```

## If something goes wrong

- **"port is already allocated":** change `APP_PORT` in `.env`, then run `docker compose up -d`.
- **The app keeps restarting:** run `docker compose logs app`. A wrong setting in `.env` is named there.
- **"password authentication failed":** the database keeps the password from its first start. Put the old one back in `.env`. If there is no data to keep, run `docker compose down -v` and start again.
- **Login succeeds but returns to the login page:** `COOKIE_SECURE` is `true`, but the site is opened with `http://`. Set it to `false` on your own computer.

## Font

Khmer and English use Kantumruy Pro, which is free to use and share under the SIL Open Font License. The license is in `public/shared/fonts/LICENSE.txt`.
