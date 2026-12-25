import 'dotenv/config';
import { initDb } from './db.js';
import { createWhatsAppClient } from './whatsapp.js';
import { createCommandHandler } from './commands.js';
import { createScheduler } from './scheduler.js';
import { createDealsAutoLoop } from './deals/index.js';
import { createWebServer } from './web/server.js';

const PORT = Number(process.env.PORT || 3000);
const WHATSAPP_DISABLED = process.env.WHATSAPP_DISABLED === '1';

async function main() {
  initDb();

  let whatsapp = null;
  if (!WHATSAPP_DISABLED) {
    whatsapp = createWhatsAppClient();
    const commandHandler = createCommandHandler(whatsapp);
    whatsapp.onMessage((msg) => commandHandler.handle(msg));
    await whatsapp.start();
  } else {
    console.log('[app] WHATSAPP_DISABLED=1 — iniciando sem conexão ao WhatsApp.');
  }

  const scheduler = createScheduler(whatsapp);
  scheduler.start();

  const dealsLoop = createDealsAutoLoop();
  dealsLoop.start();

  const web = createWebServer({ whatsapp, port: PORT });
  await web.start();

  const shutdown = async () => {
    console.log('\n[app] Encerrando...');
    scheduler.stop();
    dealsLoop.stop();
    await web.stop();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[app] Erro fatal:', err);
  process.exit(1);
});
