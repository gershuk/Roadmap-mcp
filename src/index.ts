import { RoadmapApp } from './app/roadmap-app.js';

async function main() {
  const app = new RoadmapApp();

  const shutdown = (signal: string): void => {
    console.error(`Received ${signal}, shutting down gracefully...`);
    void app.stop().finally(() => process.exit(0));
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  process.on('uncaughtException', (error) => {
    console.error('Uncaught exception:', error);
  });

  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection:', reason);
  });

  try {
    await app.start();
  } catch (error) {
    console.error('Failed to start Roadmap-mcp:', error);
    process.exit(1);
  }
}

main();
