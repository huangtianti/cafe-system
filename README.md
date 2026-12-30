# Cafe system

A cafe ordering and management system: customers order from a QR code on the table, and the cashier, kitchen and owner each have their own screen.

To put it online for a real cafe, see [docs/deploy.md](docs/deploy.md).

## Run it on GitHub (no installation)

GitHub Codespaces gives you a computer in the browser that already has Docker.

1. On the repository page, press **Code**, then the **Codespaces** tab, then **Create codespace on main**.
2. Wait a few minutes. The first start builds everything.
3. The site opens in a new tab. If it does not, open the **Ports** tab at the bottom and press the globe icon next to port 3000.
4. Log in as `demo-owner`, `demo-cashier` or `demo-kitchen` with the password `demo-pass-2026`.

Keep port 3000 **private**, because this password is written here. Stop the codespace when you finish, because running time uses your free monthly hours: go to <https://github.com/codespaces>, press **...**, then **Stop codespace**.

**Try the customer menu:** log in as `demo-owner`, press **Customer** at the top, then choose a table. It opens in a new tab, with a **Back to my screen** button. To use your phone, open **Tables and QR codes** and scan a QR code with the phone's camera. Port 3000 is private, so GitHub asks you to log in on the phone first. Use the same GitHub account.

**Try the staff screens:** the owner can press **Cashier** and **Kitchen** at the top of every screen. To see the customer's page of one order, press **Details** on the order, then **See the customer's page**. To see all screens work together, open each one in its own browser tab.

**Get a new version:** open your codespace again, then run these two lines in the terminal. Your data stays.

```bash
git pull
bash scripts/start-demo.sh
```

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
| Make a backup now | `docker compose run --rm backup now` |
| Connect or test Telegram | `docker compose exec app npm run telegram-setup` |
| Open the database | `docker compose exec db psql -U cafe cafe` |
| Create a real owner, or give an owner a new password | `docker compose exec app npm run create-owner -- sokha "Sokha Chan"` |

`docker compose down -v` also **deletes the database and all uploaded pictures**. Use it only when you want to start again from zero.

## Telegram

The cafe gets a Telegram message for each new order, and one when the cashier confirms a payment (cash or KHQR). Orders that are paid together come in one message.

1. In Telegram, open **@BotFather**, send `/newbot`, and choose a name. BotFather gives you a token.
2. Put the token in `.env`. Keep it secret, like a password.

   ```ini
   TELEGRAM_BOT_TOKEN=123456789:your-token
   ```

3. Make a Telegram group for the cafe's staff and add the bot to it. For one person, send the bot any message instead.
4. Load the token, then ask for the chat number.

   ```powershell
   docker compose up -d
   docker compose exec app npm run telegram-setup
   ```

5. Copy the `TELEGRAM_CHAT_ID=...` line into `.env`. Write `TELEGRAM_LANGUAGE=km` for messages in Khmer.
6. Run the two commands from step 4 again. This time you get a test message.

If Telegram does not answer, orders still work as normal. The app tries again for 30 minutes. If a message does not come, run `docker compose logs app`.

## Backup and restore

A backup is one file in the `backups` folder, with the whole database and all pictures.

```powershell
docker compose run --rm backup now
docker compose run --rm backup list
```

To put a backup back, stop the app first. Everything newer than the backup is lost, so the restore first saves the current data as `before-restore-...`.

```powershell
docker compose stop app
docker compose run --rm backup restore cafe-2026-12-31-030000.tar.gz
docker compose up -d
```

After a restore, everybody logs in again. A backup holds sales and password hashes, so keep it private. The `.env` file is not in the backup.

## How it works

1. Docker starts two containers: `db` (PostgreSQL) and `app` (Node.js). Only the app can reach the database.
2. When the app starts, `src/server.js` checks `.env`, then runs any new `.sql` file in `db/migrations`, then opens the site.
3. Each request goes through the steps in `src/app.js`, from top to bottom: safety rules, public pages, who is logged in, then the page or the data.
4. **Login:** the server compares the password with its saved hash. If it matches, the browser gets a cookie with a random session number. The session itself is in the `sessions` table.
5. **Owner screen:** `public/owner/owner.js` opens one section, such as `menu.js`. The section gets data from `/api/owner/...` and draws it. On the server, `src/routes/owner.js` passes each request to a file in `src/services`, which checks the data and saves it.
6. **Prices** are whole US cents (250 is $2.50). Riel is worked out from the exchange rate and rounded to the nearest 100.
7. **Customer menu:** the QR code opens `/t/<code>`, and the code tells the server which table it is. The cart stays on the phone until the customer sends it.
8. **Orders:** the phone sends only item numbers, options, quantities and notes. `src/services/orders.js` counts the price again from the database and saves a copy of all names and prices. It refuses the order if the total on the phone was different, so the customer never pays a surprise price.
9. **Order status:** a customer's order goes `waiting` → `new` (accepted) → `preparing` → `ready` → `served`. A cashier's own order starts at `new`. The allowed steps are in `NEXT_STATUS` in `src/services/staff-orders.js`. The customer's page asks for news every 5 seconds.
10. **Cashier and kitchen:** `public/shared/board.js` asks for the open orders every 3 seconds and plays the sound. Each order has a version number that goes up with every change. If two people change the same order, the second one is told to look again. On the cashier screen, `public/cashier/send-change.js` first looks at what changed: after a kitchen step it sends again by itself, and after another change the payment and cancel pop-ups show the new order.
11. **Discounts and cancelled orders** need a reason, and both are written in the owner's activity log. The owner sets the largest cashier discount in Cafe settings.
12. **Payments:** the cashier types the dollars and riel, and the screen shows the change. The server counts it again in `src/services/payments.js` with `changeFor` from `public/shared/money.js`. A payment can pay for several orders of one table. For KHQR, the cashier checks the bank app and confirms by hand.
13. **Paid orders** cannot be edited or discounted. Only the owner can cancel one (this saves a refund) or undo a wrong payment.
14. **Reports:** money belongs to the day it was paid, and a refund to the day it was given back. So the sales of an old day never change. The Week and Month views have a chart, drawn by `public/owner/sales-chart.js` without a chart library. A week starts on Monday (`periodOf` in `public/owner/report-math.js`).
15. **Pictures:** the server makes a new, small copy of each picture in the `uploads` folder. The database keeps only the file name.
16. **Telegram:** `src/services/telegram.js` looks for new orders and payments every 3 seconds and sends them one by one. The column `is_announced` in both tables remembers which ones were sent.
17. **Roles:** the server checks the role before it sends any page or data. Hiding a button is never the protection.

| Folder | What is inside |
| --- | --- |
| `db/migrations` | Changes to the database, in number order |
| `src/routes` | Receive the request |
| `src/services` | Make the decisions and talk to the database |
| `src/middleware` | Checks that run before the routes: login, roles, limits |
| `public` | What the browser shows, one folder per screen |
| `public/shared/words.js` | All English and Khmer text |
| `public/shared/form.js` | Draws all pop-up forms. The screens only list their fields. |
| `public/shared/money.js` | Money rules, used by the server and the screens |
| `public/shared/staff.js` | The top bar of the staff screens, with the links between them |
| `public/shared/customer-view.js` | Lets staff look at the customer's pages |
| `public/shared/message.js` | The short messages at the bottom of the screen |
| `public/shared/base.css` | Colors for light and dark mode, and the parts that every screen uses |
| `public/shared/theme.js`, `theme-button.js` | Remember and switch dark mode |
| `public/shared/order-line.js` | Option rules and the price of one order line, used by the server and the phone |
| `public/customer` | The menu and the order status page |
| `public/cashier`, `public/kitchen` | The staff screens for orders |
| `db/sample-menu.js` | The menu for demos, with pictures in `db/sample-photos` |
| `scripts` | Commands that you run by hand |
| `deploy`, `docs` | Settings and steps for a real server |
| `backups` | Your backup files. Git ignores them. |
| `tests` | Automatic checks. They use their own temporary databases. |

## Common changes

- **Change a word on a screen:** edit `public/shared/words.js`, in both languages.
- **Change a color of the light or dark mode:** edit the list at the top of `public/shared/base.css`. Use its names, such as `var(--card)`, in the other `.css` files.
- **Change the database:** add a new file, such as `db/migrations/009_customer_name.sql`. Never edit a file that has already run.
- **Change the login or order limits:** edit `loginLimits` or `orderLimits` in `src/middleware/security.js`.
- **Change the Telegram messages:** edit `orderMessage` or `paymentMessage` in `src/services/telegram.js`.
- **Change the cafe's name, color, logo or exchange rate:** use Cafe settings on the owner screen.
- **Add a payment API later:** check the bank's message in a new file, then save the payment with `savePayment` in `src/services/payments.js`.
- **Add a field to a form:** add it to the `fields` list in the section file, check it in the file in `src/services`, and add a column with a new migration.

## If something goes wrong

- **"port is already allocated":** change `APP_PORT` in `.env`, then run `docker compose up -d`.
- **The app keeps restarting:** run `docker compose logs app`. A wrong setting in `.env` is named there.
- **"password authentication failed":** the database keeps the password from its first start. Put the old one back in `.env`. If there is no data to keep, run `docker compose down -v` and start again.
- **`SAMPLE_PASSWORD in .env is public`:** an https site needs its own password for the demo accounts. Choose another one, or leave it empty.
- **Login succeeds but returns to the login page:** `COOKIE_SECURE` is `true`, but the site is opened with `http://`. Set it to `false` on your own computer.
- **No sound for new orders:** press **Turn on sound** at the top of the screen. Browsers allow sound only after somebody touches the page. Also check the volume of the tablet.
- **"Too many orders were sent":** one table can send 6 orders in 10 minutes, and the takeaway code 30. Wait, or run `docker compose restart app` to start the count again.

## Font

Khmer and English use Kantumruy Pro, which is free to use and share under the SIL Open Font License. The license is in `public/shared/fonts/LICENSE.txt`.
