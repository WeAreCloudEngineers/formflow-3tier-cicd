const { createDbClient } = require('./db');
const { createApp } = require('./app');

const PORT = Number(process.env.BACKEND_PORT || 3000);
const MAX_DB_RETRIES = 15;
const RETRY_DELAY_MS = 2000;

async function waitForDatabase(db) {
  for (let attempt = 1; attempt <= MAX_DB_RETRIES; attempt++) {
    try {
      await db.initSchema();
      console.log(`${new Date().toISOString()} Database connection established and schema initialized`);
      return;
    } catch (err) {
      console.warn(
        `${new Date().toISOString()} Database not ready (attempt ${attempt}/${MAX_DB_RETRIES}): ${err.message}`
      );
      if (attempt === MAX_DB_RETRIES) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}

async function start() {
  const db = createDbClient();
  await waitForDatabase(db);

  const app = createApp({ db });
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `${new Date().toISOString()} FormFlow backend listening on port ${PORT} (version: ${
        process.env.APP_VERSION || process.env.IMAGE_TAG || 'dev-local'
      })`
    );
  });

  const shutdown = async (signal) => {
    console.log(`${new Date().toISOString()} Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

start().catch((err) => {
  console.error(`${new Date().toISOString()} Fatal startup error:`, err);
  process.exit(1);
});
