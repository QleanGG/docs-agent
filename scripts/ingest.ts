/**
 * CLI entry point for ingestion.
 * Usage:
 *   npm run ingest -- --full    Full re-ingestion from GitBook
 *   npm run ingest -- --incremental  Only re-ingest changed pages
 */

import { runIngestion } from '../src/core/ingestion/pipeline.js';
import { logger } from '../src/shared/logger.js';

async function main() {
  try {
    logger.info('Starting ingestion script');
    const result = await runIngestion();
    logger.info(result, 'Ingestion script completed successfully');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Ingestion script failed');
    process.exit(1);
  }
}

main();